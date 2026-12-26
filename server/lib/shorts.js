const { getPool } = require("./db");
const shareLinks = require("./shareLinks");
const thumbnailSizes = require("./thumbnailSizes");

const LIST_TTL_MS = 60 * 1000;
const MAX_SHORTS = 200;

function sourceType(url) {
  if (/\.m3u8(\?|#|$)/i.test(url)) return "hls";
  if (/\.mpd(\?|#|$)/i.test(url)) return "dash";
  return "native";
}

function toShort(row) {
  return {
    id: row.id,
    shareCode: row.share_code || "",
    title: row.title,
    videoUrl: row.video_url,
    type: sourceType(row.video_url),
    thumbnail: row.thumbnail || "",
    thumbnailSmall: row.thumbnail_small || "",
    durationSeconds: row.duration_seconds || null,
    free: Boolean(row.is_free),
    views: Number(row.views) || 0,
    createdAt: row.created_at,
    category: row.category_id && row.category_name ? { name: row.category_name, avatar: row.category_avatar_small || row.category_avatar || "" } : null,
  };
}

const SELECT_ENABLED = `SELECT s.id, s.title, s.video_url, s.thumbnail, s.duration_seconds, s.is_free, s.views, s.created_at, s.category_id,
    c.name AS category_name, c.avatar AS category_avatar, ${thumbnailSizes.smallColumn()},
    ${thumbnailSizes.smallOf("c.avatar")} AS category_avatar_small, ${shareLinks.codeColumn("short", "s.id")}
  FROM shorts s LEFT JOIN categories c ON c.id = s.category_id ${thumbnailSizes.join("s.thumbnail")}
  WHERE s.is_enabled`;

async function loadEnabled() {
  const { rows } = await getPool().query(`${SELECT_ENABLED} ORDER BY s.created_at DESC, s.id DESC LIMIT ?`, [MAX_SHORTS]);
  return rows.map(toShort);
}

// Edits made in the admin show up within LIST_TTL_MS. A failed refresh keeps serving the old list.
let cached = null;
let loading = null;

async function listEnabled() {
  if (cached && Date.now() - cached.loadedAt < LIST_TTL_MS) return cached.shorts;
  loading ||= loadEnabled()
    .then((shorts) => {
      cached = { shorts, loadedAt: Date.now() };
      return shorts;
    })
    .catch((err) => {
      if (!cached) throw err;
      console.error(`shorts refresh failed: ${err.message}`);
      cached.loadedAt = Date.now();
      return cached.shorts;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** An enabled short, also one too old for the list, or null. */
async function find(id) {
  const listed = (await listEnabled()).find((item) => String(item.id) === String(id));
  if (listed || !/^\d{1,9}$/.test(id)) return listed ?? null;
  const { rows } = await getPool().query(`${SELECT_ENABLED} AND s.id = ?`, [Number(id)]);
  return rows.length ? toShort(rows[0]) : null;
}

const lockedShort = (short) => ({ ...short, videoUrl: "", type: undefined, locked: true });

/**
 * Every short, for everyone: Pro gets them all playable. Anyone else gets the Pro ones without their video URL,
 * so a stream they can't play never reaches their browser.
 */
async function forViewer(member) {
  const all = await listEnabled();
  if (member?.role === "pro") return { shorts: all };
  return { shorts: freeFirst(all).map((short) => (short.free ? short : lockedShort(short))) };
}

/** One short as `forViewer` gives it, or null. */
async function getForViewer(id, member) {
  const short = await find(id);
  return short && !short.free && member?.role !== "pro" ? lockedShort(short) : short;
}

// The newest free short leads, so the shelf and the Shorts tab open on one this viewer can play.
function freeFirst(shorts) {
  const at = shorts.findIndex((short) => short.free);
  return at > 0 ? [shorts[at], ...shorts.slice(0, at), ...shorts.slice(at + 1)] : shorts;
}

/** Counts a view of a short this viewer may play; false when there's no such short. */
async function addView(id, member) {
  const short = await find(id);
  if (!short || (!short.free && member?.role !== "pro")) return false;
  await getPool().query("UPDATE shorts SET views = views + 1 WHERE id = ?", [short.id]);
  // The cached list keeps its own count so the viewer's next load already includes this view.
  short.views += 1;
  return true;
}

module.exports = { listEnabled, forViewer, getForViewer, addView };
