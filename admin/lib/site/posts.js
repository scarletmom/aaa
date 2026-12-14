const { getPool, transaction, oncePerDatabase } = require("./db");
const thumbnailSizes = require("./thumbnailSizes");

const TAG_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;
const COLUMNS = `r.post_tag, r.title, r.thumbnail, r.description, r.real_url, r.real_url_type, r.run_workflow, r.access_level, r.preview_tag,
  r.sort_order, r.is_enabled, r.views, r.duration_seconds, r.created_at, r.updated_at, r.category_id, c.name AS category_name,
  c.avatar AS category_avatar, c.is_pro AS category_pro,
  ${thumbnailSizes.smallOf("r.thumbnail")} AS thumbnail_small, ${thumbnailSizes.smallOf("c.avatar")} AS category_avatar_small`;
const FROM = "resources r LEFT JOIN categories c ON c.id = r.category_id";
const ORDER = "ORDER BY r.sort_order ASC, r.created_at DESC";

const isValidTag = (postTag) => typeof postTag === "string" && TAG_PATTERN.test(postTag);

// "player" streams the Real URL in the news site's player; "iframe" shows the page in an iframe there.
const REAL_URL_TYPES = ["player", "iframe"];
const realUrlTypeOf = (value) => (REAL_URL_TYPES.includes(value) ? value : "player");

// Who may play a post: "default" follows its category (Pro if the category is), "free" is anyone, "pro" is Member Pro.
const ACCESS_LEVELS = ["default", "free", "pro"];
const accessLevelOf = (value) => (ACCESS_LEVELS.includes(value) ? value : "default");

// Columns link-gate's tables lack. The defaults keep existing posts as they were: Player posts, Iframe posts shown as
// is without running a workflow, and free to watch. preview_tag names a Pro post's free version. The videos server
// adds the same ones.
const ADDED_COLUMNS = {
  resources: [
    ["real_url_type", "VARCHAR(8) NOT NULL DEFAULT 'player' AFTER real_url"],
    ["run_workflow", "TINYINT(1) NOT NULL DEFAULT 0 AFTER real_url_type"],
    ["access_level", "VARCHAR(8) NOT NULL DEFAULT 'default' AFTER run_workflow"],
    ["preview_tag", "VARCHAR(64) NULL AFTER access_level"],
  ],
  categories: [["is_pro", "TINYINT(1) NOT NULL DEFAULT 0"]],
};

// Every category a post is in; resources.category_id stays its main one, the first, which the sites show on the video.
// post_tag takes the collation of resources.post_tag so the two compare in joins. The videos server creates it too.
async function createCategoryLinks() {
  const [[column]] = await getPool().query(
    `SELECT CHARACTER_SET_NAME AS charset, COLLATION_NAME AS collation FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'resources' AND COLUMN_NAME = 'post_tag'`
  );
  const name = (value, fallback) => (/^\w+$/.test(value || "") ? value : fallback);
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS resource_categories (
      post_tag     VARCHAR(64) CHARACTER SET ${name(column?.charset, "utf8mb4")} COLLATE ${name(column?.collation, "utf8mb4_unicode_ci")} NOT NULL,
      category_id  INT NOT NULL,
      position     SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      PRIMARY KEY (post_tag, category_id),
      KEY ix_resource_categories_category (category_id)
    ) ENGINE=InnoDB`);
  // Main categories set before this table existed, or by link-gate, which only knows category_id.
  await getPool().query(
    "INSERT IGNORE INTO resource_categories (post_tag, category_id, position) SELECT post_tag, category_id, 0 FROM resources WHERE category_id IS NOT NULL"
  );
}

const ensureSchema = oncePerDatabase(async () => {
  await addColumns();
  await createCategoryLinks();
});

async function addColumns() {
  for (const [table, columns] of Object.entries(ADDED_COLUMNS)) {
    const [rows] = await getPool().query(
      "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
      [table]
    );
    const present = new Set(rows.map((row) => row.name));
    for (const [name, definition] of columns) {
      if (present.has(name)) continue;
      await getPool()
        .query(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)
        .catch((err) => {
          if (err.code !== "ER_DUP_FIELDNAME") throw err;
        });
    }
  }
}

function slugify(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
}

const LINKS = `SELECT rc.post_tag, rc.position, c.id, c.name, c.avatar, c.is_pro, ${thumbnailSizes.smallOf("c.avatar")} AS avatar_small
  FROM resource_categories rc JOIN categories c ON c.id = rc.category_id`;

const toCategory = (row) => ({ id: row.id, name: row.name, avatar: row.avatar, avatarSmall: row.avatar_small || "", isPro: Boolean(row.is_pro) });

/** Each post's categories by tag, in the order they were picked. */
async function categoriesByTag(postTag) {
  const [rows] = await getPool().query(
    `${LINKS} ${postTag ? "WHERE rc.post_tag = ?" : ""} ORDER BY rc.position ASC, c.name ASC`,
    postTag ? [postTag] : []
  );
  const byTag = new Map();
  for (const row of rows) {
    if (!byTag.has(row.post_tag)) byTag.set(row.post_tag, []);
    byTag.get(row.post_tag).push(toCategory(row));
  }
  return byTag;
}

/** Unique positive category ids, in order; `categoryIds` wins over a single `categoryId`. */
function categoryIdsOf({ categoryIds, categoryId } = {}) {
  const raw = Array.isArray(categoryIds) ? categoryIds : categoryId ? [categoryId] : [];
  return [...new Set(raw.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
}

async function linkCategories(connection, postTag, ids) {
  await connection.query("DELETE FROM resource_categories WHERE post_tag = ?", [postTag]);
  if (ids.length) {
    await connection.query("INSERT INTO resource_categories (post_tag, category_id, position) VALUES ?", [ids.map((id, i) => [postTag, id, i])]);
  }
}

/**
 * Posts whose main category is `categoryId` but no longer list it (all of them when `keepTags` is null) take their next
 * category as the main one, or none.
 */
async function promoteNextCategory(connection, categoryId, keepTags = null) {
  await connection.query(
    `UPDATE resources r SET r.category_id = (
       SELECT rc.category_id FROM resource_categories rc WHERE rc.post_tag = r.post_tag ORDER BY rc.position ASC, rc.category_id ASC LIMIT 1)
     WHERE r.category_id = ? ${keepTags?.length ? "AND r.post_tag NOT IN (?)" : ""}`,
    keepTags?.length ? [categoryId, keepTags] : [categoryId]
  );
}

function toPost(row, { withUrl = false, links = [] } = {}) {
  const main = row.category_id
    ? { id: row.category_id, name: row.category_name, avatar: row.category_avatar, avatarSmall: row.category_avatar_small || "", isPro: Boolean(row.category_pro) }
    : null;
  const categories = main ? [main, ...links.filter((category) => category.id !== main.id)] : links;
  return {
    postTag: row.post_tag,
    title: row.title,
    thumbnail: row.thumbnail,
    thumbnailSmall: row.thumbnail_small || "",
    description: row.description,
    ...(withUrl ? { realUrl: row.real_url, realUrlType: realUrlTypeOf(row.real_url_type), runWorkflow: Boolean(row.run_workflow) } : {}),
    accessLevel: accessLevelOf(row.access_level),
    previewTag: row.preview_tag || "",
    sortOrder: row.sort_order,
    enabled: Boolean(row.is_enabled),
    views: Number(row.views) || 0,
    durationSeconds: row.duration_seconds || null,
    categoryId: main?.id ?? null,
    category: main,
    categoryIds: categories.map((category) => category.id),
    categories,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function list() {
  await Promise.all([ensureSchema(), thumbnailSizes.ensureTable()]);
  const [[rows], links] = await Promise.all([getPool().query(`SELECT ${COLUMNS} FROM ${FROM} ${ORDER}`), categoriesByTag()]);
  return rows.map((row) => toPost(row, { withUrl: true, links: links.get(row.post_tag) }));
}

async function get(postTag) {
  if (!isValidTag(postTag)) return null;
  await Promise.all([ensureSchema(), thumbnailSizes.ensureTable()]);
  const [[rows], links] = await Promise.all([
    getPool().query(`SELECT ${COLUMNS} FROM ${FROM} WHERE r.post_tag = ? LIMIT 1`, [postTag]),
    categoriesByTag(postTag),
  ]);
  return rows.length ? toPost(rows[0], { withUrl: true, links: links.get(rows[0].post_tag) }) : null;
}

async function exists(postTag) {
  const [rows] = await getPool().query("SELECT 1 FROM resources WHERE post_tag = ? LIMIT 1", [postTag]);
  return rows.length > 0;
}

// `root` itself when free, else root-first, root-(first + 1) ... until one is.
async function freeTag(root, first = 2) {
  let candidate = root;
  for (let counter = first; await exists(candidate); counter += 1) {
    const suffix = `-${counter}`;
    candidate = root.slice(0, 64 - suffix.length) + suffix;
  }
  return candidate;
}

// Slug of the title, with -2, -3 ... (or from `first`) appended until the tag is free.
async function uniqueTag(source, first = 2) {
  const root = slugify(source);
  return root ? freeTag(root, first) : "";
}

async function tagWithRealUrl(realUrl) {
  const [rows] = await getPool().query("SELECT post_tag FROM resources WHERE real_url = ? LIMIT 1", [realUrl]);
  return rows[0]?.post_tag || null;
}

// New posts go above everything else, matching link-gate's admin.
async function create({ postTag, title, thumbnail, description, realUrl, realUrlType, runWorkflow = false, accessLevel, previewTag = "", durationSeconds = null, ...rest }) {
  await ensureSchema();
  const ids = categoryIdsOf(rest);
  await transaction(async (connection) => {
    const [[{ nextOrder }]] = await connection.query("SELECT COALESCE(MIN(sort_order), 1) - 1 AS nextOrder FROM resources");
    await connection.query(
      `INSERT INTO resources (post_tag, title, thumbnail, description, real_url, real_url_type, run_workflow, access_level, preview_tag, sort_order,
         category_id, duration_seconds)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [postTag, title, thumbnail, description, realUrl, realUrlTypeOf(realUrlType), runWorkflow ? 1 : 0, accessLevelOf(accessLevel), previewTag || null,
        nextOrder, ids[0] ?? null, durationSeconds]
    );
    await linkCategories(connection, postTag, ids);
  });
}

async function update(postTag, { title, thumbnail, description, realUrl, realUrlType, runWorkflow = false, accessLevel, previewTag = "", durationSeconds = null, ...rest }) {
  await ensureSchema();
  const ids = categoryIdsOf(rest);
  return transaction(async (connection) => {
    const [result] = await connection.query(
      `UPDATE resources SET title = ?, thumbnail = ?, description = ?, real_url = ?, real_url_type = ?, run_workflow = ?, access_level = ?,
         preview_tag = ?, category_id = ?, duration_seconds = ?
       WHERE post_tag = ?`,
      [title, thumbnail, description, realUrl, realUrlTypeOf(realUrlType), runWorkflow ? 1 : 0, accessLevelOf(accessLevel), previewTag || null, ids[0] ?? null,
        durationSeconds, postTag]
    );
    if (!result.affectedRows) return false;
    await linkCategories(connection, postTag, ids);
    return true;
  });
}

/** Why `previewTag` can't be the free version of `postTag`, or "". */
async function previewProblem(postTag, previewTag) {
  if (!previewTag) return "";
  if (!isValidTag(previewTag)) return "Pick a post from the list.";
  if (postTag && previewTag.toLowerCase() === postTag.toLowerCase()) return "A post can't be its own free version.";
  await ensureSchema();
  const [rows] = await getPool().query("SELECT preview_tag FROM resources WHERE post_tag = ? LIMIT 1", [previewTag]);
  if (!rows.length) return "That post no longer exists. Pick another one.";
  if (rows[0].preview_tag) return "That post has a free version of its own, so it can't be one. Pick a shorter cut.";
  return "";
}

async function takenTagsAndUrls() {
  const [rows] = await getPool().query("SELECT post_tag, real_url FROM resources");
  return {
    tags: new Set(rows.map((r) => r.post_tag.toLowerCase())),
    urls: new Set(rows.map((r) => r.real_url)),
  };
}

/** Adds the posts above everything else in the given order, leaving out any whose tag was taken meanwhile. Returns how many were added. */
async function insertMany(items) {
  await ensureSchema();
  const [[{ firstOrder }]] = await getPool().query("SELECT COALESCE(MIN(sort_order), 1) - ? AS firstOrder FROM resources", [items.length]);
  const now = new Date();
  let added = 0;
  for (let i = 0; i < items.length; i += 500) {
    const chunk = items.slice(i, i + 500);
    const values = chunk.map((p, j) => [
      p.postTag,
      p.title,
      p.thumbnail,
      p.description,
      p.realUrl,
      realUrlTypeOf(p.realUrlType),
      p.runWorkflow ? 1 : 0,
      firstOrder + i + j,
      categoryIdsOf(p)[0] ?? null,
      p.durationSeconds ?? null,
      p.views || 0,
      p.enabled === false ? 0 : 1,
      p.createdAt || now,
    ]);
    const [result] = await getPool().query(
      `INSERT IGNORE INTO resources (post_tag, title, thumbnail, description, real_url, real_url_type, run_workflow, sort_order, category_id,
         duration_seconds, views, is_enabled, created_at) VALUES ?`,
      [values]
    );
    added += result.affectedRows;
    // A post whose tag was taken meanwhile was left out above; the IGNORE keeps the other post's own categories.
    const links = chunk.flatMap((p) => categoryIdsOf(p).map((id, position) => [p.postTag, id, position]));
    if (links.length) await getPool().query("INSERT IGNORE INTO resource_categories (post_tag, category_id, position) VALUES ?", [links]);
  }
  return added;
}

// Only while the post still has the imported thumbnail, so an edit made meanwhile wins. updated_at is pinned: it isn't an edit.
async function replaceThumbnail(postTag, from, to) {
  const [result] = await getPool().query(
    "UPDATE resources SET thumbnail = ?, updated_at = updated_at WHERE post_tag = ? AND thumbnail = ?",
    [to, postTag, from]
  );
  return result.affectedRows > 0;
}

async function setEnabled(postTag, enabled) {
  const [result] = await getPool().query("UPDATE resources SET is_enabled = ? WHERE post_tag = ?", [enabled ? 1 : 0, postTag]);
  return result.affectedRows > 0;
}

async function setAccessLevel(postTag, accessLevel) {
  const [result] = await getPool().query("UPDATE resources SET access_level = ? WHERE post_tag = ?", [accessLevelOf(accessLevel), postTag]);
  return result.affectedRows > 0;
}

const isProPost = (post) => post.accessLevel === "pro" || (post.accessLevel !== "free" && post.categories.some((category) => category.isPro));

// Free version tag → the Pro post's tag, paired as the sites pair them (admin/web's freeVersionOwners does the same).
function freeVersionOwners(posts) {
  const tags = new Set(posts.map((post) => post.postTag));
  const owners = new Map();
  for (const post of posts) {
    if (isProPost(post) && post.previewTag && post.previewTag !== post.postTag && tags.has(post.previewTag)) owners.set(post.previewTag, post.postTag);
  }
  for (const [freeTag, proTag] of owners) if (owners.has(proTag)) owners.delete(freeTag);
  return owners;
}

// A Pro post and its free version move as one and stay next to each other, as the admin lists them.
async function move(postTag, direction) {
  const posts = await list();
  const owners = freeVersionOwners(posts);
  const freeOf = new Map([...owners].map(([freeTag, proTag]) => [proTag, freeTag]));
  const heads = posts.map((post) => post.postTag).filter((tag) => !owners.has(tag));
  const from = heads.indexOf(postTag);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= heads.length) return false;

  [heads[from], heads[to]] = [heads[to], heads[from]];
  const tags = heads.flatMap((tag) => (freeOf.has(tag) ? [tag, freeOf.get(tag)] : [tag]));
  await transaction(async (connection) => {
    for (let i = 0; i < tags.length; i += 1) {
      await connection.query("UPDATE resources SET sort_order = ? WHERE post_tag = ?", [i + 1, tags[i]]);
    }
  });
  return true;
}

async function remove(postTag) {
  await ensureSchema();
  const [result] = await getPool().query("DELETE FROM resources WHERE post_tag = ?", [postTag]);
  await getPool().query("DELETE FROM resource_categories WHERE post_tag = ?", [postTag]);
  return result.affectedRows > 0;
}

async function removeMany(postTags) {
  const tags = postTags.filter((tag) => typeof tag === "string" && tag);
  if (!tags.length) return 0;
  await ensureSchema();
  const [result] = await getPool().query("DELETE FROM resources WHERE post_tag IN (?)", [tags]);
  await getPool().query("DELETE FROM resource_categories WHERE post_tag IN (?)", [tags]);
  return result.affectedRows;
}

module.exports = {
  list,
  removeMany,
  get,
  exists,
  uniqueTag,
  freeTag,
  tagWithRealUrl,
  create,
  update,
  takenTagsAndUrls,
  insertMany,
  replaceThumbnail,
  setEnabled,
  setAccessLevel,
  move,
  remove,
  isValidTag,
  slugify,
  realUrlTypeOf,
  REAL_URL_TYPES,
  accessLevelOf,
  previewProblem,
  ensureSchema,
  categoryIdsOf,
  promoteNextCategory,
};
