const { getPool } = require("./db");
const thumbnailSizes = require("./thumbnailSizes");

const TAG_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;
const LIST_TTL_MS = 60 * 1000;
const COLUMNS = `r.post_tag, r.title, r.thumbnail, r.description, r.real_url, r.real_url_type, r.run_workflow, r.access_level, r.preview_tag,
  r.views, r.duration_seconds, r.created_at, r.category_id, c.name AS category_name, c.avatar AS category_avatar, c.is_pro AS category_pro,
  ${thumbnailSizes.smallColumn()},
  ${thumbnailSizes.smallOf("c.avatar")} AS category_avatar_small`;

const isValidTag = (tag) => typeof tag === "string" && TAG_PATTERN.test(tag);

// linkproxy adds these columns too; whichever starts first on an older database creates them. The defaults
// keep existing posts as they were: Player posts, Iframe posts shown without running a workflow, and free to watch.
// access_level is 'default' (the category decides), 'free' or 'pro'; preview_tag names a Pro video's free version.
const ADDED_COLUMNS = {
  resources: [
    ["real_url_type", "VARCHAR(8) NOT NULL DEFAULT 'player' AFTER real_url"],
    ["run_workflow", "TINYINT(1) NOT NULL DEFAULT 0 AFTER real_url_type"],
    ["access_level", "VARCHAR(8) NOT NULL DEFAULT 'default' AFTER run_workflow"],
    ["preview_tag", "VARCHAR(64) NULL AFTER access_level"],
  ],
  categories: [["is_pro", "TINYINT(1) NOT NULL DEFAULT 0"]],
};

let schemaReady = null;

// Every category a post is in; resources.category_id stays its main one. linkproxy creates the same table. post_tag
// takes the collation of resources.post_tag so the two compare in joins.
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
  await getPool().query(
    "INSERT IGNORE INTO resource_categories (post_tag, category_id, position) SELECT post_tag, category_id, 0 FROM resources WHERE category_id IS NOT NULL"
  );
}

function ensureSchema() {
  schemaReady ||= (async () => {
    await addColumns();
    await createCategoryLinks();
  })().catch((err) => {
    schemaReady = null;
    throw err;
  });
  return schemaReady;
}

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
    .slice(0, 64);
}

const toCategory = (row) => ({ id: row.id, name: row.name, slug: slugify(row.name), avatar: row.avatar_small || row.avatar || "", pro: Boolean(row.is_pro) });

function toVideo(row, links = []) {
  const main = row.category_id
    ? { id: row.category_id, name: row.category_name, slug: slugify(row.category_name), avatar: row.category_avatar_small || row.category_avatar || "" }
    : null;
  const categories = main ? [main, ...links.filter((category) => category.id !== main.id)] : links;
  return {
    tag: row.post_tag,
    title: row.title,
    thumbnail: row.thumbnail || "",
    thumbnailSmall: row.thumbnail_small || "",
    description: row.description || "",
    realUrl: row.real_url,
    realUrlType: row.real_url_type === "iframe" ? "iframe" : "player",
    runWorkflow: Boolean(row.run_workflow),
    accessLevel: ["free", "pro"].includes(row.access_level) ? row.access_level : "default",
    previewTag: row.preview_tag || "",
    // Any Pro category makes a post Pro unless the post says otherwise.
    categoryPro: Boolean(row.category_pro) || links.some((category) => category.pro),
    views: Number(row.views) || 0,
    durationSeconds: row.duration_seconds || null,
    createdAt: row.created_at,
    category: main,
    // The main category first; only the server uses the list, to find a video on each of its category pages.
    categories: categories.map(({ pro, ...category }) => category),
  };
}

/**
 * Works out who may play each video. A Pro video (set on the post, or by a Pro category unless the post is set Free)
 * may name a free version: that one is always free, is left out of the lists (the Pro video's card stands for both),
 * and is what a viewer without Pro plays instead.
 */
function withAccess(videos) {
  const byTag = new Map(videos.map((video) => [video.tag, video]));
  const ownPro = (video) => video.accessLevel === "pro" || (video.accessLevel === "default" && video.categoryPro);
  const fullOf = new Map();
  for (const video of videos) {
    if (ownPro(video) && video.previewTag !== video.tag && byTag.has(video.previewTag)) fullOf.set(video.previewTag, video);
  }
  return videos.map((video) => {
    const full = fullOf.get(video.tag);
    const pro = !full && ownPro(video);
    // Two Pro videos may name the same free version; it belongs to one of them.
    const free = pro && fullOf.get(video.previewTag) === video ? byTag.get(video.previewTag) : null;
    return {
      ...video,
      pro,
      freeVersion: free ? { tag: free.tag, title: free.title, durationSeconds: free.durationSeconds } : null,
      fullVersion: full ? { tag: full.tag } : null,
    };
  });
}

// The real URL and how access is decided never leave the server; everything else is safe to hand to the browser.
function publicVideo({ realUrl, realUrlType, runWorkflow, accessLevel, previewTag, categoryPro, categories, freeVersion, fullVersion, ...video }) {
  return { ...video, preview: freeVersion ? { durationSeconds: freeVersion.durationSeconds } : null };
}

const canPlay = (video, member) => !video.pro || member?.role === "member-pro";

// Edits made in linkproxy show up within LIST_TTL_MS. A failed refresh keeps serving the old list.
let cached = null;
let loading = null;

async function loadEnabled() {
  await Promise.all([ensureSchema(), thumbnailSizes.ensureTable()]);
  const [[rows], [links]] = await Promise.all([
    getPool().query(
      `SELECT ${COLUMNS} FROM resources r LEFT JOIN categories c ON c.id = r.category_id ${thumbnailSizes.join("r.thumbnail")}
       WHERE r.is_enabled = 1 ORDER BY r.sort_order ASC, r.created_at DESC`
    ),
    getPool().query(
      `SELECT rc.post_tag, c.id, c.name, c.avatar, c.is_pro, ${thumbnailSizes.smallOf("c.avatar")} AS avatar_small
       FROM resource_categories rc JOIN categories c ON c.id = rc.category_id ORDER BY rc.position ASC, c.name ASC`
    ),
  ]);
  const byTag = new Map();
  for (const link of links) {
    if (!byTag.has(link.post_tag)) byTag.set(link.post_tag, []);
    byTag.get(link.post_tag).push(toCategory(link));
  }
  return withAccess(rows.map((row) => toVideo(row, byTag.get(row.post_tag))));
}

// Every enabled video, free versions of Pro videos included.
async function loadAll() {
  if (cached && Date.now() - cached.loadedAt < LIST_TTL_MS) return cached.videos;
  loading ||= loadEnabled()
    .then((videos) => {
      cached = { videos, listed: videos.filter((video) => !video.fullVersion), loadedAt: Date.now() };
      return videos;
    })
    .catch((err) => {
      if (!cached) throw err;
      console.error(`video list refresh failed: ${err.message}`);
      cached.loadedAt = Date.now();
      return cached.videos;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** The videos shown in lists, feeds and Up next. */
async function listEnabled() {
  await loadAll();
  return cached.listed;
}

async function get(tag) {
  if (!isValidTag(tag)) return null;
  return (await loadAll()).find((video) => video.tag === tag) || null;
}

const PAGE_SIZE = 40;
const MAX_PAGE_SIZE = 100;

const matchesQuery = (video, needle) =>
  [video.title, video.description, ...video.categories.map((category) => category.name)].join(" ").toLowerCase().includes(needle);

// A channel's picture is its category avatar, or else its newest video's thumbnail.
function channelsOf(all) {
  const channels = new Map();
  const newestFirst = [...all].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  for (const video of newestFirst) {
    const thumbnail = video.thumbnailSmall || video.thumbnail;
    for (const category of video.categories) {
      const known = channels.get(category.name);
      if (!known) channels.set(category.name, { name: category.name, slug: category.slug, avatar: category.avatar || thumbnail, count: 1 });
      else {
        known.count += 1;
        if (!known.avatar) known.avatar = thumbnail;
      }
    }
  }
  return [...channels.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * One page of the catalogue, filtered by search words and a channel (by name) or category (by slug); `channels` always
 * lists every channel in `all`. `ordered` is the list to page through (the home feed passes its ranking). A category's
 * videos come most viewed first.
 */
function pageOf(all, { page, pageSize, q, channel, category } = {}, ordered = all) {
  const size = Math.min(Math.max(Math.floor(Number(pageSize)) || PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const needle = String(q ?? "").trim().toLowerCase();
  const channelName = String(channel ?? "");
  const categorySlug = String(category ?? "");
  const matching = ordered.filter(
    (video) =>
      (!channelName || video.categories.some((item) => item.name === channelName)) &&
      (!categorySlug || video.categories.some((item) => item.slug === categorySlug)) &&
      (!needle || matchesQuery(video, needle))
  );
  if (categorySlug) matching.sort((a, b) => b.views - a.views);
  const pages = Math.max(Math.ceil(matching.length / size), 1);
  const current = Math.min(Math.max(Math.floor(Number(page)) || 1, 1), pages);
  return {
    videos: matching.slice((current - 1) * size, current * size),
    page: current,
    pages,
    pageSize: size,
    total: matching.length,
    channels: channelsOf(all),
  };
}

// updated_at is pinned so a view doesn't look like an edit in the admin.
async function addView(tag) {
  await getPool().query("UPDATE resources SET views = views + 1, updated_at = updated_at WHERE post_tag = ?", [tag]);
}

module.exports = { listEnabled, get, pageOf, addView, publicVideo, canPlay, isValidTag };
