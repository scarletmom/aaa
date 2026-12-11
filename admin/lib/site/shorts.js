const { getPool, oncePerDatabase } = require("./db");
const thumbnailSizes = require("./thumbnailSizes");

// The API server creates the same table; whichever starts first on a database makes it.
const CREATE_SHORTS = `
CREATE TABLE IF NOT EXISTS shorts (
  id                INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  title             VARCHAR(255)   NOT NULL,
  video_url         VARCHAR(2048)  NOT NULL,
  thumbnail         VARCHAR(2048)  NOT NULL DEFAULT '',
  duration_seconds  INT UNSIGNED   NULL,
  category_id       INT            NULL,
  is_enabled        TINYINT(1)     NOT NULL DEFAULT 1,
  created_at        TIMESTAMP(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        TIMESTAMP(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_shorts_enabled_created (is_enabled, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const SELECT = `SELECT s.id, s.title, s.video_url, s.thumbnail, s.duration_seconds, s.category_id, s.is_enabled, s.is_free, s.created_at,
  c.name AS category_name, c.avatar AS category_avatar,
  ${thumbnailSizes.smallOf("s.thumbnail")} AS thumbnail_small, ${thumbnailSizes.smallOf("c.avatar")} AS category_avatar_small
  FROM shorts s LEFT JOIN categories c ON c.id = s.category_id`;

// Shorts are for Member Pro; is_free marks the few anyone may watch. The videos server adds the column too.
async function addFreeColumn() {
  const [rows] = await getPool().query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shorts' AND COLUMN_NAME = 'is_free' LIMIT 1"
  );
  if (rows.length) return;
  await getPool()
    .query("ALTER TABLE shorts ADD COLUMN is_free TINYINT(1) NOT NULL DEFAULT 0 AFTER is_enabled")
    .catch((err) => {
      if (err.code !== "ER_DUP_FIELDNAME") throw err;
    });
}

const ensureTable = oncePerDatabase(() => Promise.all([getPool().query(CREATE_SHORTS).then(addFreeColumn), thumbnailSizes.ensureTable()]));

// Added by the first import: where a short came from and its id there. Shorts made by hand keep remote_id NULL,
// which a unique key allows any number of times.
const IMPORT_COLUMNS = [
  ["source", "VARCHAR(64) NOT NULL DEFAULT '' AFTER category_id"],
  ["remote_id", "VARCHAR(128) NULL AFTER source"],
];
const REMOTE_KEY = "uq_shorts_source_remote";

const ignoreCode = (code) => (err) => {
  if (err.code !== code) throw err;
};

const ensureImportColumns = oncePerDatabase(async () => {
  await ensureTable();
  const [columns] = await getPool().query(
    "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shorts'"
  );
  const present = new Set(columns.map((row) => row.name));
  for (const [name, definition] of IMPORT_COLUMNS) {
    if (!present.has(name)) await getPool().query(`ALTER TABLE shorts ADD COLUMN ${name} ${definition}`).catch(ignoreCode("ER_DUP_FIELDNAME"));
  }
  const [indexes] = await getPool().query(
    "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shorts' AND INDEX_NAME = ? LIMIT 1",
    [REMOTE_KEY]
  );
  if (!indexes.length) await getPool().query(`ALTER TABLE shorts ADD UNIQUE KEY ${REMOTE_KEY} (source, remote_id)`).catch(ignoreCode("ER_DUP_KEYNAME"));
});

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function toShort(row) {
  return {
    id: row.id,
    title: row.title,
    videoUrl: row.video_url,
    thumbnail: row.thumbnail || "",
    thumbnailSmall: row.thumbnail_small || "",
    durationSeconds: row.duration_seconds || null,
    categoryId: row.category_id || null,
    category: row.category_id && row.category_name ? { id: row.category_id, name: row.category_name, avatar: row.category_avatar || "", avatarSmall: row.category_avatar_small || "" } : null,
    enabled: Boolean(row.is_enabled),
    free: Boolean(row.is_free),
    createdAt: row.created_at,
  };
}

async function list() {
  await ensureTable();
  const [rows] = await getPool().query(`${SELECT} ORDER BY s.created_at DESC, s.id DESC`);
  return rows.map(toShort);
}

async function get(id) {
  const parsed = parseId(id);
  if (!parsed) return null;
  await ensureTable();
  const [rows] = await getPool().query(`${SELECT} WHERE s.id = ?`, [parsed]);
  return rows.length ? toShort(rows[0]) : null;
}

async function create({ title, videoUrl, thumbnail, durationSeconds, categoryId, free = false }) {
  await ensureTable();
  const [result] = await getPool().query(
    "INSERT INTO shorts (title, video_url, thumbnail, duration_seconds, category_id, is_free) VALUES (?, ?, ?, ?, ?, ?)",
    [title, videoUrl, thumbnail, durationSeconds, categoryId, free ? 1 : 0]
  );
  return result.insertId;
}

async function update(id, { title, videoUrl, thumbnail, durationSeconds, categoryId, free = false }) {
  await ensureTable();
  const [result] = await getPool().query(
    "UPDATE shorts SET title = ?, video_url = ?, thumbnail = ?, duration_seconds = ?, category_id = ?, is_free = ? WHERE id = ?",
    [title, videoUrl, thumbnail, durationSeconds, categoryId, free ? 1 : 0, id]
  );
  return result.affectedRows > 0;
}

async function setEnabled(id, enabled) {
  const parsed = parseId(id);
  if (!parsed) return false;
  const [result] = await getPool().query("UPDATE shorts SET is_enabled = ? WHERE id = ?", [enabled ? 1 : 0, parsed]);
  return result.affectedRows > 0;
}

async function setFree(id, free) {
  const parsed = parseId(id);
  if (!parsed) return false;
  const [result] = await getPool().query("UPDATE shorts SET is_free = ? WHERE id = ?", [free ? 1 : 0, parsed]);
  return result.affectedRows > 0;
}

async function remove(id) {
  const parsed = parseId(id);
  if (!parsed) return false;
  const [result] = await getPool().query("DELETE FROM shorts WHERE id = ?", [parsed]);
  return result.affectedRows > 0;
}

async function removeMany(ids) {
  const parsed = ids.map(parseId).filter(Boolean);
  if (!parsed.length) return 0;
  const [result] = await getPool().query("DELETE FROM shorts WHERE id IN (?)", [parsed]);
  return result.affectedRows;
}

/** Remote ids already saved for `source` and every video URL, lower-cased (the table's collation ignores case). */
async function takenRemoteIdsAndUrls(source) {
  await ensureImportColumns();
  const [rows] = await getPool().query("SELECT source, remote_id, video_url FROM shorts");
  const wanted = source.toLowerCase();
  return {
    remoteIds: new Set(rows.filter((r) => r.remote_id != null && r.source.toLowerCase() === wanted).map((r) => r.remote_id.toLowerCase())),
    urls: new Set(rows.map((r) => r.video_url.toLowerCase())),
  };
}

/**
 * Adds the shorts so the first one ends up on top of the list, quietly leaving out any whose remote id was taken
 * meanwhile. Returns how many were added.
 */
async function insertMany(shorts, source) {
  await ensureImportColumns();
  const now = new Date();
  const values = [...shorts]
    .reverse()
    .map((s) => [s.title, s.videoUrl, s.thumbnail, s.durationSeconds, s.categoryId, source, s.remoteId || null, s.createdAt || now]);
  let added = 0;
  for (let i = 0; i < values.length; i += 500) {
    const [result] = await getPool().query(
      "INSERT IGNORE INTO shorts (title, video_url, thumbnail, duration_seconds, category_id, source, remote_id, created_at) VALUES ?",
      [values.slice(i, i + 500)]
    );
    added += result.affectedRows;
  }
  return added;
}

// Only while the short still has the original thumbnail, so an edit made meanwhile isn't overwritten.
async function replaceThumbnail(videoUrl, from, to) {
  const [result] = await getPool().query(
    "UPDATE shorts SET thumbnail = ?, updated_at = updated_at WHERE video_url = ? AND thumbnail = ?",
    [to, videoUrl, from]
  );
  return result.affectedRows > 0;
}

module.exports = { list, get, create, update, setEnabled, setFree, remove, removeMany, parseId, takenRemoteIdsAndUrls, insertMany, replaceThumbnail };
