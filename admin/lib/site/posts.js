const { getPool, transaction } = require("./db");
const thumbnailSizes = require("./thumbnailSizes");

const TAG_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;
const COLUMNS = `r.post_tag, r.title, r.thumbnail, r.description, r.real_url, r.real_url_type, r.run_workflow, r.sort_order, r.is_enabled,
  r.views, r.duration_seconds, r.created_at, r.updated_at, r.category_id, c.name AS category_name, c.avatar AS category_avatar,
  ${thumbnailSizes.smallOf("r.thumbnail")} AS thumbnail_small, ${thumbnailSizes.smallOf("c.avatar")} AS category_avatar_small`;
const FROM = "resources r LEFT JOIN categories c ON c.id = r.category_id";
const ORDER = "ORDER BY r.sort_order ASC, r.created_at DESC";

const isValidTag = (postTag) => typeof postTag === "string" && TAG_PATTERN.test(postTag);

// "player" streams the Real URL in the news site's player; "iframe" shows the page in an iframe there.
const REAL_URL_TYPES = ["player", "iframe"];
const realUrlTypeOf = (value) => (REAL_URL_TYPES.includes(value) ? value : "player");

// Columns link-gate's table lacks. The defaults keep existing posts as they were: Player posts,
// and Iframe posts shown as is without running a workflow. The videos server adds the same ones.
const ADDED_COLUMNS = [
  ["real_url_type", "VARCHAR(8) NOT NULL DEFAULT 'player' AFTER real_url"],
  ["run_workflow", "TINYINT(1) NOT NULL DEFAULT 0 AFTER real_url_type"],
];

let schemaReady = null;

function ensureSchema() {
  schemaReady ||= (async () => {
    const [rows] = await getPool().query(
      "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'resources'"
    );
    const present = new Set(rows.map((row) => row.name));
    for (const [name, definition] of ADDED_COLUMNS) {
      if (present.has(name)) continue;
      await getPool()
        .query(`ALTER TABLE resources ADD COLUMN ${name} ${definition}`)
        .catch((err) => {
          if (err.code !== "ER_DUP_FIELDNAME") throw err;
        });
    }
  })().catch((err) => {
    schemaReady = null;
    throw err;
  });
  return schemaReady;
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

function toPost(row, { withUrl = false } = {}) {
  return {
    postTag: row.post_tag,
    title: row.title,
    thumbnail: row.thumbnail,
    thumbnailSmall: row.thumbnail_small || "",
    description: row.description,
    ...(withUrl ? { realUrl: row.real_url, realUrlType: realUrlTypeOf(row.real_url_type), runWorkflow: Boolean(row.run_workflow) } : {}),
    sortOrder: row.sort_order,
    enabled: Boolean(row.is_enabled),
    views: Number(row.views) || 0,
    durationSeconds: row.duration_seconds || null,
    categoryId: row.category_id || null,
    category: row.category_id
      ? { id: row.category_id, name: row.category_name, avatar: row.category_avatar, avatarSmall: row.category_avatar_small || "" }
      : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function list() {
  await Promise.all([ensureSchema(), thumbnailSizes.ensureTable()]);
  const [rows] = await getPool().query(`SELECT ${COLUMNS} FROM ${FROM} ${ORDER}`);
  return rows.map((row) => toPost(row, { withUrl: true }));
}

async function get(postTag) {
  if (!isValidTag(postTag)) return null;
  await Promise.all([ensureSchema(), thumbnailSizes.ensureTable()]);
  const [rows] = await getPool().query(`SELECT ${COLUMNS} FROM ${FROM} WHERE r.post_tag = ? LIMIT 1`, [postTag]);
  return rows.length ? toPost(rows[0], { withUrl: true }) : null;
}

async function exists(postTag) {
  const [rows] = await getPool().query("SELECT 1 FROM resources WHERE post_tag = ? LIMIT 1", [postTag]);
  return rows.length > 0;
}

// Slug of the title, with -2, -3 ... appended until the tag is free.
async function uniqueTag(source) {
  const root = slugify(source);
  if (!root) return "";
  let candidate = root;
  for (let counter = 2; await exists(candidate); counter += 1) {
    const suffix = `-${counter}`;
    candidate = root.slice(0, 64 - suffix.length) + suffix;
  }
  return candidate;
}

// New posts go above everything else, matching link-gate's admin.
async function create({ postTag, title, thumbnail, description, realUrl, realUrlType, runWorkflow = false, categoryId = null, durationSeconds = null }) {
  await ensureSchema();
  const [[{ nextOrder }]] = await getPool().query("SELECT COALESCE(MIN(sort_order), 1) - 1 AS nextOrder FROM resources");
  await getPool().query(
    `INSERT INTO resources (post_tag, title, thumbnail, description, real_url, real_url_type, run_workflow, sort_order, category_id, duration_seconds)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [postTag, title, thumbnail, description, realUrl, realUrlTypeOf(realUrlType), runWorkflow ? 1 : 0, nextOrder, categoryId, durationSeconds]
  );
}

async function update(postTag, { title, thumbnail, description, realUrl, realUrlType, runWorkflow = false, categoryId = null, durationSeconds = null }) {
  await ensureSchema();
  const [result] = await getPool().query(
    `UPDATE resources SET title = ?, thumbnail = ?, description = ?, real_url = ?, real_url_type = ?, run_workflow = ?, category_id = ?,
       duration_seconds = ?
     WHERE post_tag = ?`,
    [title, thumbnail, description, realUrl, realUrlTypeOf(realUrlType), runWorkflow ? 1 : 0, categoryId, durationSeconds, postTag]
  );
  return result.affectedRows > 0;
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
    const values = items.slice(i, i + 500).map((p, j) => [
      p.postTag,
      p.title,
      p.thumbnail,
      p.description,
      p.realUrl,
      realUrlTypeOf(p.realUrlType),
      p.runWorkflow ? 1 : 0,
      firstOrder + i + j,
      p.categoryId || null,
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

async function move(postTag, direction) {
  const tags = (await list()).map((post) => post.postTag);
  const from = tags.indexOf(postTag);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from === -1 || to < 0 || to >= tags.length) return false;

  [tags[from], tags[to]] = [tags[to], tags[from]];
  await transaction(async (connection) => {
    for (let i = 0; i < tags.length; i += 1) {
      await connection.query("UPDATE resources SET sort_order = ? WHERE post_tag = ?", [i + 1, tags[i]]);
    }
  });
  return true;
}

async function remove(postTag) {
  const [result] = await getPool().query("DELETE FROM resources WHERE post_tag = ?", [postTag]);
  return result.affectedRows > 0;
}

module.exports = {
  list,
  get,
  exists,
  uniqueTag,
  create,
  update,
  takenTagsAndUrls,
  insertMany,
  replaceThumbnail,
  setEnabled,
  move,
  remove,
  isValidTag,
  slugify,
  realUrlTypeOf,
  REAL_URL_TYPES,
};
