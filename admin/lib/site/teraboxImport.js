const { HTTP_URL, TERABOX_KEY, TERABOX_DURATION, canonicalTeraboxUrl } = require("./inputs");
const { readCsv, parseViews, parseCreatedAt } = require("./csv");
const teraboxVideos = require("./teraboxVideos");
const { createThumbnailUploads } = require("./thumbnailUploads");

const thumbnailUploads = createThumbnailUploads({ name: "terabox", replaceThumbnail: teraboxVideos.replaceThumbnail });

const FIELDS = ["key", "title", "thumbnail", "duration", "views", "createdAt", "teraboxUrl"];
const HEADER_NAMES = {
  key: ["id", "key", "video_key"],
  title: ["file_name", "filename", "title", "name"],
  thumbnail: ["thumbnail", "thumb", "thumbnail_url"],
  duration: ["duration", "length"],
  teraboxUrl: ["url", "terabox_url", "link", "share_url"],
  views: ["views", "view_count", "views_count", "plays"],
  createdAt: ["created_at", "created", "date", "upload_date", "uploaded_at", "published_at"],
};
const VIDEO_EXTENSION = /\.(mp4|mkv|mov|avi|webm|m4v|ts|flv|wmv|3gp|mpe?g)$/i;

function formatSeconds(total) {
  const pad = (n) => String(n).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${pad(minutes)}:${pad(total % 60)}`;
}

/** Seconds, m:ss or h:mm:ss in; the table's "04:23" / "1:02:03" out. Null when unreadable. */
function normalizeDuration(raw) {
  if (!raw) return "";
  let seconds;
  if (/^\d+(\.\d+)?$/.test(raw)) seconds = Math.round(Number(raw));
  else if (/^\d+(:\d{1,2}){1,2}$/.test(raw)) seconds = raw.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  else return null;
  const text = formatSeconds(seconds);
  return TERABOX_DURATION.test(text) ? text : null;
}

function titleFromFileName(fileName) {
  return fileName.replace(VIDEO_EXTENSION, "").trim() || fileName;
}

function videoOf(cells, read) {
  const cell = (field, max) => read(cells, field, max);
  const key = cell("key", 64);
  const title = titleFromFileName(cell("title", 300)).slice(0, 255);
  const thumbnail = cell("thumbnail", 2048);
  const teraboxUrl = cell("teraboxUrl", 2048);
  const duration = normalizeDuration(cell("duration", 16));
  const views = parseViews(cell("views", 32));
  const createdAt = parseCreatedAt(cell("createdAt", 40));

  if (!key) return { error: "id is empty" };
  if (!TERABOX_KEY.test(key)) return { error: `id “${key}” must be up to 32 letters, digits, underscores or hyphens` };
  if (!title) return { error: "file_name is empty" };
  if (thumbnail && !HTTP_URL.test(thumbnail)) return { error: "thumbnail must start with http:// or https://" };
  if (duration === null) return { error: `duration “${cell("duration", 16)}” isn't seconds, mm:ss or h:mm:ss` };
  if (teraboxUrl && !HTTP_URL.test(teraboxUrl)) return { error: "url must start with http:// or https://" };
  if (views === null) return { error: `views “${cell("views", 32)}” isn't a whole number` };
  if (createdAt === false) return { error: `created_at “${cell("createdAt", 40)}” isn't a date like 2026-11-28 14:30:00 or a Unix timestamp` };
  return { video: { key, title, thumbnail, duration, views, createdAt, teraboxUrl: teraboxUrl ? canonicalTeraboxUrl(teraboxUrl) : "" } };
}

function duplicateReason(video, inFile, taken) {
  const key = video.key.toLowerCase();
  const url = video.teraboxUrl.toLowerCase();
  if (inFile.keys.has(key)) return `id “${video.key}” appears earlier in the file`;
  if (taken.keys.has(key)) return `id “${video.key}” already exists`;
  if (url && inFile.urls.has(url)) return "url appears earlier in the file";
  if (url && taken.urls.has(url)) return "url is already used by another video";
  return "";
}

/**
 * Adds a row to terabox_videos for each CSV record (id, file_name, thumbnail, duration, views, created_at, url).
 * The header row is optional; without one the columns are read in that order.
 * Thumbnails are then uploaded to our image host in the background and the rows switched to the hosted URLs.
 */
async function importCsv(csv) {
  const { rows, cell } = readCsv(csv, { fields: FIELDS, headerNames: HEADER_NAMES, required: ["key", "title"], noun: "video" });

  const taken = await teraboxVideos.takenKeysAndUrls();
  const inFile = { keys: new Set(), urls: new Set() };
  const videos = [];
  const skipped = [];
  for (const { cells, row } of rows) {
    const { video, error } = videoOf(cells, cell);
    const reason = error || duplicateReason(video, inFile, taken);
    if (reason) {
      skipped.push({ row, reason });
      continue;
    }
    inFile.keys.add(video.key.toLowerCase());
    if (video.teraboxUrl) inFile.urls.add(video.teraboxUrl.toLowerCase());
    videos.push(video);
  }

  const added = videos.length ? await teraboxVideos.insertMany(videos) : 0;
  const thumbnails = added ? thumbnailUploads.enqueue(videos.map(({ key, thumbnail }) => ({ id: key, thumbnail }))) : 0;
  return { added, skipped, raced: videos.length - added, thumbnails };
}

module.exports = { importCsv, thumbnailUploads };
