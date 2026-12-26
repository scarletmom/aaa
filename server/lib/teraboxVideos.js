const { getPool } = require("./db");
const shareLinks = require("./shareLinks");
const thumbnailSizes = require("./thumbnailSizes");

const PAGE_SIZE = 40;
const MAX_PAGE_SIZE = 100;

const TRENDING_DAYS = 7;
const TODAY = "(NOW() AT TIME ZONE 'UTC')::date";

// Without a Terabox URL a video isn't finished: only the admin sees it.
const IS_PUBLIC = "terabox_url IS NOT NULL AND terabox_url <> ''";

const likePattern = (text) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

function toVideo(row) {
  return {
    key: row.video_key,
    shareCode: row.share_code || "",
    title: row.title,
    teraboxUrl: row.terabox_url,
    thumbnail: row.thumbnail || "",
    thumbnailSmall: row.thumbnail_small || "",
    duration: row.duration || "",
    views: Number(row.views) || 0,
    createdAt: row.created_at,
  };
}

const COLUMNS = `v.video_key, v.title, v.terabox_url, v.thumbnail, v.duration, v.views, v.created_at, ${thumbnailSizes.smallColumn()},
  ${shareLinks.codeColumn("terabox", "v.id")}`;

// Trending ranks by views over the last 7 days, then by all-time views, so it is never empty.
const SORTS = {
  trending: {
    join: `LEFT JOIN (
      SELECT video_id, SUM(views) AS recent_views FROM terabox_video_views
      WHERE day > ${TODAY} - ${TRENDING_DAYS} GROUP BY video_id
    ) AS recent ON recent.video_id = v.id`,
    order: "COALESCE(recent.recent_views, 0) DESC, v.views DESC, v.created_at DESC, v.id DESC",
  },
  popular: { join: "", order: "v.views DESC, v.created_at DESC, v.id DESC" },
  recent: { join: "", order: "v.created_at DESC, v.id DESC" },
};

/** One page of the public Terabox videos in `sort` order (trending, popular or recent), optionally matching search words in the title. */
async function pageOf({ page, pageSize, q, sort } = {}) {
  const size = Math.min(Math.max(Math.floor(Number(pageSize)) || PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const needle = String(q ?? "").trim().slice(0, 100);
  const where = needle ? `${IS_PUBLIC} AND title ILIKE ?` : IS_PUBLIC;
  const params = needle ? [likePattern(needle)] : [];
  const sortName = Object.hasOwn(SORTS, String(sort)) ? String(sort) : "recent";
  const { join, order } = SORTS[sortName];

  const { rows: [{ total }] } = await getPool().query(`SELECT COUNT(*) AS total FROM terabox_videos WHERE ${where}`, params);
  const pages = Math.max(Math.ceil(Number(total) / size), 1);
  const current = Math.min(Math.max(Math.floor(Number(page)) || 1, 1), pages);
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS}
     FROM terabox_videos AS v ${join} ${thumbnailSizes.join("v.thumbnail")}
     WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, size, (current - 1) * size]
  );
  return { videos: rows.map(toVideo), page: current, pages, pageSize: size, total: Number(total), sort: sortName };
}

const KEY_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

async function addView(key) {
  if (!KEY_PATTERN.test(String(key))) return false;
  const { rows: [video] } = await getPool().query(`SELECT id FROM terabox_videos WHERE LOWER(video_key) = LOWER(?) AND ${IS_PUBLIC}`, [key]);
  if (!video) return false;
  await getPool().query("UPDATE terabox_videos SET views = views + 1 WHERE id = ?", [video.id]);
  await getPool().query(
    `INSERT INTO terabox_video_views (video_id, day, views) VALUES (?, ${TODAY}, 1)
     ON CONFLICT (video_id, day) DO UPDATE SET views = terabox_video_views.views + 1`,
    [video.id]
  );
  return true;
}

/** The public videos among `keys`, as a Map by key; unknown or unfinished ones are left out. */
async function byKeys(keys) {
  const wanted = [...new Set(keys)].filter((key) => KEY_PATTERN.test(String(key)));
  if (!wanted.length) return new Map();
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS}
     FROM terabox_videos AS v ${thumbnailSizes.join("v.thumbnail")} WHERE LOWER(v.video_key) = ANY(?) AND ${IS_PUBLIC}`,
    [wanted.map((key) => key.toLowerCase())]
  );
  return new Map(rows.map((row) => [row.video_key, toVideo(row)]));
}

/** One public video, or null. */
async function get(key) {
  const [video] = (await byKeys([key])).values();
  return video ?? null;
}

module.exports = { pageOf, addView, byKeys, get };
