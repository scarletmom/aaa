const { getPool } = require("./db");
const shareLinks = require("./shareLinks");
const thumbnailSizes = require("./thumbnailSizes");

const SELECT = `SELECT s.id, s.title, s.video_url, s.thumbnail, s.duration_seconds, s.category_id, s.is_enabled, s.is_free, s.created_at,
  c.name AS category_name, c.avatar AS category_avatar,
  ${thumbnailSizes.smallOf("s.thumbnail")} AS thumbnail_small, ${thumbnailSizes.smallOf("c.avatar")} AS category_avatar_small,
  ${shareLinks.codeColumn("short", "s.id")}
  FROM shorts s LEFT JOIN categories c ON c.id = s.category_id`;

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function toShort(row) {
  return {
    id: row.id,
    shareUrl: shareLinks.urlOf(row.share_code),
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
  const { rows } = await getPool().query(`${SELECT} ORDER BY s.created_at DESC, s.id DESC`);
  return rows.map(toShort);
}

async function get(id) {
  const parsed = parseId(id);
  if (!parsed) return null;
  const { rows } = await getPool().query(`${SELECT} WHERE s.id = ?`, [parsed]);
  return rows.length ? toShort(rows[0]) : null;
}

async function create({ title, videoUrl, thumbnail, durationSeconds, categoryId, free = false }) {
  const result = await getPool().query(
    "INSERT INTO shorts (title, video_url, thumbnail, duration_seconds, category_id, is_free) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
    [title, videoUrl, thumbnail, durationSeconds, categoryId, Boolean(free)]
  );
  return result.rows[0].id;
}

async function update(id, { title, videoUrl, thumbnail, durationSeconds, categoryId, free = false }) {
  const result = await getPool().query(
    "UPDATE shorts SET title = ?, video_url = ?, thumbnail = ?, duration_seconds = ?, category_id = ?, is_free = ?, updated_at = NOW() WHERE id = ?",
    [title, videoUrl, thumbnail, durationSeconds, categoryId, Boolean(free), id]
  );
  return result.rowCount > 0;
}

async function setEnabled(id, enabled) {
  const parsed = parseId(id);
  if (!parsed) return false;
  const result = await getPool().query("UPDATE shorts SET is_enabled = ?, updated_at = NOW() WHERE id = ?", [Boolean(enabled), parsed]);
  return result.rowCount > 0;
}

async function setFree(id, free) {
  const parsed = parseId(id);
  if (!parsed) return false;
  const result = await getPool().query("UPDATE shorts SET is_free = ?, updated_at = NOW() WHERE id = ?", [Boolean(free), parsed]);
  return result.rowCount > 0;
}

async function remove(id) {
  const parsed = parseId(id);
  if (!parsed) return false;
  const result = await getPool().query("DELETE FROM shorts WHERE id = ?", [parsed]);
  return result.rowCount > 0;
}

async function removeMany(ids) {
  const parsed = ids.map(parseId).filter(Boolean);
  if (!parsed.length) return 0;
  const result = await getPool().query("DELETE FROM shorts WHERE id = ANY(?)", [parsed]);
  return result.rowCount;
}

/** Remote ids already saved for `source` and every video URL, lower-cased (the table's unique index ignores case). */
async function takenRemoteIdsAndUrls(source) {
  const { rows } = await getPool().query("SELECT source, remote_id, video_url FROM shorts");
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
  const now = new Date();
  const values = [...shorts]
    .reverse()
    .map((s) => [s.title, s.videoUrl, s.thumbnail, s.durationSeconds, s.categoryId, source, s.remoteId || null, s.createdAt || now, Boolean(s.free), s.enabled !== false]);
  let added = 0;
  for (let i = 0; i < values.length; i += 500) {
    const result = await getPool().query(
      "INSERT INTO shorts (title, video_url, thumbnail, duration_seconds, category_id, source, remote_id, created_at, is_free, is_enabled) VALUES ? ON CONFLICT DO NOTHING",
      [values.slice(i, i + 500)]
    );
    added += result.rowCount;
  }
  return added;
}

// Only while the short still has the original thumbnail, so an edit made meanwhile isn't overwritten.
async function replaceThumbnail(videoUrl, from, to) {
  const result = await getPool().query(
    "UPDATE shorts SET thumbnail = ? WHERE video_url = ? AND thumbnail = ?",
    [to, videoUrl, from]
  );
  return result.rowCount > 0;
}

module.exports = { list, get, create, update, setEnabled, setFree, remove, removeMany, parseId, takenRemoteIdsAndUrls, insertMany, replaceThumbnail };
