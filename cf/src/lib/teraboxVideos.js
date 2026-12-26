import { connect } from "./db.js";

// PostgreSQL's code for a row that a unique index refuses. The server and the admin create the table and its indexes.
const DUPLICATE_KEY = "23505";

const VIDEO_EXTENSION = /\.(mp4|mkv|mov|avi|webm|m4v|flv|wmv|ts)$/i;
const KEY_ATTEMPTS = 5;

const httpUrl = (value) => (typeof value === "string" && /^https?:\/\//i.test(value) ? value.slice(0, 2048) : "");

/** The share's id: `surl=` in the link, or the part after `/s/1`. */
function shareIdOf(link) {
  try {
    const url = new URL(link);
    return url.searchParams.get("surl") || /^\/s\/1([\w-]+)/.exec(url.pathname)?.[1] || null;
  } catch {
    return null;
  }
}

// One spelling per share, so the same video pasted from another mirror domain isn't saved twice.
const canonicalLink = (shareId) => `https://www.terabox.com/s/1${shareId}`;

function formatDuration(value) {
  const seconds = Math.floor(Number(value));
  if (!Number.isFinite(seconds) || seconds <= 0) return typeof value === "string" && /^\d{1,2}(:\d{2}){1,2}$/.test(value) ? value : "";
  const pad = (n) => String(n).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${pad(minutes)}:${pad(seconds % 60)}`;
}

/** The video the stream API found in the share, as a terabox_videos row, or null when it found none. */
function videoFrom(data, shareId) {
  if (data?.status !== "success" || !Array.isArray(data.list)) return null;
  const file = data.list.find((item) => item?.type === "video") ?? data.list[0];
  if (!file) return null;
  const name = typeof file.name === "string" ? file.name.trim().replace(VIDEO_EXTENSION, "") : "";
  return {
    title: (name || "Terabox video").slice(0, 255),
    teraboxUrl: canonicalLink(shareId),
    thumbnail: httpUrl(file.thumbnail),
    duration: formatDuration(file.duration ?? file.duration_seconds ?? file.time),
  };
}

// A 7-digit key like 1767079; a clash with an existing key just picks another.
const randomKey = () => String(1_000_000 + crypto.getRandomValues(new Uint32Array(1))[0] % 9_000_000);

/**
 * Saves a resolved share to terabox_videos once; a link already there is left alone.
 * Runs after the reply has gone to the viewer, so it never slows their video down.
 */
export async function saveTeraboxVideo(env, link, data) {
  const shareId = shareIdOf(link);
  const video = shareId && videoFrom(data, shareId);
  if (!video) return;

  const db = await connect(env);
  if (!db) {
    console.warn("terabox save skipped: no HYPERDRIVE binding");
    return;
  }
  try {
    const existing = await db.query("SELECT 1 FROM terabox_videos WHERE LOWER(terabox_url) = LOWER($1) LIMIT 1", [video.teraboxUrl]);
    if (existing.rows.length) return;

    for (let attempt = 1; ; attempt += 1) {
      try {
        await db.query("INSERT INTO terabox_videos (video_key, title, terabox_url, thumbnail, duration) VALUES ($1, $2, $3, $4, $5)", [
          randomKey(),
          video.title,
          video.teraboxUrl,
          video.thumbnail,
          video.duration,
        ]);
        return;
      } catch (err) {
        if (err.code !== DUPLICATE_KEY) throw err;
        // Someone saved the same link between the check above and this insert.
        if (err.constraint === "uq_terabox_videos_url") return;
        if (attempt >= KEY_ATTEMPTS) throw err;
      }
    }
  } finally {
    await db.end().catch(() => {});
  }
}
