const { getPool } = require("./db");
const shareLinks = require("./shareLinks");
const thumbnailSizes = require("./thumbnailSizes");

const SELECT = `SELECT id, video_key, title, terabox_url, thumbnail, ${thumbnailSizes.smallOf("thumbnail")} AS thumbnail_small,
  duration, views, created_at, updated_at, ${shareLinks.codeColumn("terabox", "terabox_videos.id")} FROM terabox_videos`;

function toVideo(row) {
  return {
    id: row.id,
    key: row.video_key,
    shareUrl: shareLinks.urlOf(row.share_code),
    title: row.title,
    teraboxUrl: row.terabox_url || "",
    thumbnail: row.thumbnail || "",
    thumbnailSmall: row.thumbnail_small || "",
    duration: row.duration || "",
    views: Number(row.views) || 0,
    public: Boolean(row.terabox_url),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Every Terabox video, including unfinished ones with no Terabox URL yet (those stay off the site). */
async function list() {
  const { rows } = await getPool().query(`${SELECT} ORDER BY created_at DESC, id DESC`);
  return rows.map(toVideo);
}

async function get(id) {
  const parsed = parseId(id);
  if (!parsed) return null;
  const { rows } = await getPool().query(`${SELECT} WHERE id = ?`, [parsed]);
  return rows.length ? toVideo(rows[0]) : null;
}

async function keyTaken(key, exceptId) {
  const { rows } = await getPool().query("SELECT 1 FROM terabox_videos WHERE LOWER(video_key) = LOWER(?) AND id <> ? LIMIT 1", [key, exceptId]);
  return rows.length > 0;
}

async function urlTaken(url, exceptId) {
  if (!url) return false;
  const { rows } = await getPool().query("SELECT 1 FROM terabox_videos WHERE LOWER(terabox_url) = LOWER(?) AND id <> ? LIMIT 1", [url, exceptId]);
  return rows.length > 0;
}

// An empty Terabox URL is stored as NULL: the video goes back to unfinished and leaves the site.
async function update(id, { key, title, teraboxUrl, thumbnail, duration }) {
  const result = await getPool().query(
    "UPDATE terabox_videos SET video_key = ?, title = ?, terabox_url = ?, thumbnail = ?, duration = ?, updated_at = NOW() WHERE id = ?",
    [key, title, teraboxUrl || null, thumbnail, duration, id]
  );
  return result.rowCount > 0;
}

async function remove(id) {
  const parsed = parseId(id);
  if (!parsed) return false;
  const result = await getPool().query("DELETE FROM terabox_videos WHERE id = ?", [parsed]);
  return result.rowCount > 0;
}

async function removeMany(ids) {
  const parsed = ids.map(parseId).filter(Boolean);
  if (!parsed.length) return 0;
  const result = await getPool().query("DELETE FROM terabox_videos WHERE id = ANY(?)", [parsed]);
  return result.rowCount;
}

/** Lowercased keys and URLs already in the table; the unique indexes compare case-insensitively. */
async function takenKeysAndUrls() {
  const { rows } = await getPool().query("SELECT video_key, terabox_url FROM terabox_videos");
  return {
    keys: new Set(rows.map((r) => r.video_key.toLowerCase())),
    urls: new Set(rows.filter((r) => r.terabox_url).map((r) => r.terabox_url.toLowerCase())),
  };
}

/** Adds the videos, quietly leaving out any whose key or URL was taken meanwhile. Returns how many were added. */
async function insertMany(videos) {
  const now = new Date();
  let added = 0;
  for (let i = 0; i < videos.length; i += 500) {
    const values = videos
      .slice(i, i + 500)
      .map((v) => [v.key, v.title, v.teraboxUrl || null, v.thumbnail, v.duration, v.views || 0, v.createdAt || now]);
    const result = await getPool().query(
      "INSERT INTO terabox_videos (video_key, title, terabox_url, thumbnail, duration, views, created_at) VALUES ? ON CONFLICT DO NOTHING",
      [values]
    );
    added += result.rowCount;
  }
  return added;
}

// Only while the row still has the imported thumbnail, so an edit made meanwhile wins. updated_at stays: it isn't an edit.
async function replaceThumbnail(key, from, to) {
  const result = await getPool().query(
    "UPDATE terabox_videos SET thumbnail = ? WHERE LOWER(video_key) = LOWER(?) AND thumbnail = ?",
    [to, key, from]
  );
  return result.rowCount > 0;
}

module.exports = { list, get, keyTaken, urlTaken, update, remove, removeMany, takenKeysAndUrls, insertMany, replaceThumbnail };
