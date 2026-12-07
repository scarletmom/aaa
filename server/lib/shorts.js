const { getPool } = require("./db");
const thumbnailSizes = require("./thumbnailSizes");

const LIST_TTL_MS = 60 * 1000;
const MAX_SHORTS = 200;

// The admin (linkproxy) creates the same table; whichever starts first on a database makes it.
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

async function addColumn(name, definition) {
  const [rows] = await getPool().query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'shorts' AND COLUMN_NAME = ? LIMIT 1",
    [name]
  );
  if (rows.length) return;
  await getPool()
    .query(`ALTER TABLE shorts ADD COLUMN ${name} ${definition}`)
    .catch((err) => {
      if (err.code !== "ER_DUP_FIELDNAME") throw err;
    });
}

// Shorts are for Member Pro; is_free marks the few anyone may watch. The admin adds the column too.
const addFreeColumn = () => addColumn("is_free", "TINYINT(1) NOT NULL DEFAULT 0 AFTER is_enabled");
const addViewsColumn = () => addColumn("views", "INT UNSIGNED NOT NULL DEFAULT 0 AFTER is_free");

let tableReady = null;
function ensureTable() {
  tableReady ||= getPool()
    .query(CREATE_SHORTS)
    .then(addFreeColumn)
    .then(addViewsColumn)
    .catch((err) => {
      tableReady = null;
      throw err;
    });
  return tableReady;
}

function sourceType(url) {
  if (/\.m3u8(\?|#|$)/i.test(url)) return "hls";
  if (/\.mpd(\?|#|$)/i.test(url)) return "dash";
  return "native";
}

function toShort(row) {
  return {
    id: row.id,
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

async function loadEnabled() {
  await Promise.all([ensureTable(), thumbnailSizes.ensureTable()]);
  const [rows] = await getPool().query(
    `SELECT s.id, s.title, s.video_url, s.thumbnail, s.duration_seconds, s.is_free, s.views, s.created_at, s.category_id,
       c.name AS category_name, c.avatar AS category_avatar, ${thumbnailSizes.smallColumn()},
       ${thumbnailSizes.smallOf("c.avatar")} AS category_avatar_small
     FROM shorts s LEFT JOIN categories c ON c.id = s.category_id ${thumbnailSizes.join("s.thumbnail")}
     WHERE s.is_enabled = 1 ORDER BY s.created_at DESC, s.id DESC LIMIT ?`,
    [MAX_SHORTS]
  );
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

const lockedShort = (short) => ({ ...short, videoUrl: "", type: undefined, locked: true });

/**
 * Every short, for everyone: Member Pro gets them all playable. Anyone else gets the Pro ones without their video URL,
 * so a stream they can't play never reaches their browser.
 */
async function forViewer(member) {
  const all = await listEnabled();
  if (member?.role === "member-pro") return { shorts: all };
  return { shorts: freeFirst(all).map((short) => (short.free ? short : lockedShort(short))) };
}

// The newest free short leads, so the shelf and the Shorts tab open on one this viewer can play.
function freeFirst(shorts) {
  const at = shorts.findIndex((short) => short.free);
  return at > 0 ? [shorts[at], ...shorts.slice(0, at), ...shorts.slice(at + 1)] : shorts;
}

/** Counts a view of a short this viewer may play; false when there's no such short. */
async function addView(id, member) {
  const short = (await listEnabled()).find((item) => String(item.id) === String(id));
  if (!short || (!short.free && member?.role !== "member-pro")) return false;
  await getPool().query("UPDATE shorts SET views = views + 1, updated_at = updated_at WHERE id = ?", [short.id]);
  // The cached list keeps its own count so the viewer's next load already includes this view.
  short.views += 1;
  return true;
}

module.exports = { listEnabled, forViewer, addView };
