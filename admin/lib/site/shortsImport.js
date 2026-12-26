const { HTTP_URL, InputError } = require("./inputs");
const { readCsv, parseCreatedAt } = require("./csv");
const { parseDuration } = require("./media");
const shorts = require("./shorts");
const { categoryLookup, parseSwitch } = require("./postImport");
const categories = require("./categories");
const { createThumbnailUploads } = require("./thumbnailUploads");

const thumbnailUploads = createThumbnailUploads({ name: "shorts", replaceThumbnail: shorts.replaceThumbnail });

const FIELDS = ["remoteId", "title", "videoUrl", "thumbnail", "duration", "category", "createdAt", "accessLevel", "enabled"];
const HEADER_NAMES = {
  remoteId: ["id", "remote_id", "key", "video_id"],
  title: ["title", "name", "file_name"],
  videoUrl: ["video_url", "url", "link", "stream_url"],
  thumbnail: ["thumbnail", "thumb", "thumbnail_url", "image", "poster"],
  duration: ["duration", "length", "duration_seconds"],
  category: ["category", "category_name", "category_id"],
  createdAt: ["created_at", "created", "date", "upload_date", "uploaded_at", "published_at"],
  accessLevel: ["access_level"],
  enabled: ["enabled"],
};
const MAX_SOURCE = 64;

function shortOf(cells, read, categoryIdOf) {
  const cell = (field, max) => read(cells, field, max);
  const remoteId = cell("remoteId", 129);
  const title = cell("title", 255);
  const videoUrl = cell("videoUrl", 2049);
  const thumbnail = cell("thumbnail", 2049);
  const durationText = cell("duration", 12);
  const categoryText = cell("category", 100);
  const createdText = cell("createdAt", 40);
  const accessText = cell("accessLevel", 16).toLowerCase();
  const enabledText = cell("enabled", 16);

  const durationSeconds = parseDuration(durationText);
  const categoryId = categoryIdOf(categoryText);
  const createdAt = parseCreatedAt(createdText);
  const enabled = parseSwitch(enabledText, true);

  if (remoteId.length > 128) return { error: "id is longer than 128 characters" };
  if (!title) return { error: "title is empty" };
  if (!videoUrl) return { error: "video_url is empty" };
  if (!HTTP_URL.test(videoUrl)) return { error: "video_url must start with http:// or https://" };
  if (videoUrl.length > 2048) return { error: "video_url is longer than 2048 characters" };
  if (thumbnail && !HTTP_URL.test(thumbnail)) return { error: "thumbnail must start with http:// or https://" };
  if (thumbnail.length > 2048) return { error: "thumbnail is longer than 2048 characters" };
  if (Number.isNaN(durationSeconds)) return { error: `duration “${durationText}” isn't seconds, m:ss or h:mm:ss` };
  if (categoryId === false && /^\d+$/.test(categoryText)) return { error: `no category has the id ${categoryText}` };
  if (createdAt === false) return { error: `created_at “${createdText}” isn't a date like 2026-11-28 14:30:00 or a Unix timestamp` };
  if (accessText && !["free", "pro"].includes(accessText)) return { error: `access_level “${accessText}” must be free or pro` };
  if (enabled === null) return { error: `enabled “${enabledText}” isn't yes or no` };
  const newCategory = categoryId === false ? categoryText : "";
  return { short: { remoteId, title, videoUrl, thumbnail, durationSeconds, categoryId: newCategory ? null : categoryId, createdAt, free: accessText === "free", enabled }, newCategory };
}

function duplicateReason(short, inFile, taken) {
  const remoteId = short.remoteId.toLowerCase();
  const url = short.videoUrl.toLowerCase();
  if (remoteId && inFile.remoteIds.has(remoteId)) return `id “${short.remoteId}” appears earlier in the file`;
  if (remoteId && taken.remoteIds.has(remoteId)) return `id “${short.remoteId}” already exists`;
  if (inFile.urls.has(url)) return "video_url appears earlier in the file";
  if (taken.urls.has(url)) return "video_url is already used by another short";
  return "";
}

/**
 * Adds a short for each CSV record (id, title, video_url, thumbnail, duration, category, created_at, access_level,
 * enabled), at the top of the list in the file's order. `id` is the short's id in `source` (e.g. the API it came from) and is optional;
 * rows whose id was already imported from that source, or whose video_url is already used, are skipped.
 * A blank duration stays blank, and thumbnails are kept as given.
 */
async function importCsv(csv, { source = "", uploadThumbnails = false } = {}) {
  const sourceName = String(source ?? "").trim();
  if (sourceName.length > MAX_SOURCE) throw new InputError({ source: `Source must be up to ${MAX_SOURCE} characters.` });
  const { rows, cell } = readCsv(csv, { fields: FIELDS, headerNames: HEADER_NAMES, required: ["title", "videoUrl"], noun: "short" });

  const [taken, categoryIdOf] = await Promise.all([shorts.takenRemoteIdsAndUrls(sourceName), categoryLookup()]);
  const inFile = { remoteIds: new Set(), urls: new Set() };
  const accepted = [];
  const skipped = [];
  const created = new Map();
  for (const { cells, row } of rows) {
    const { short, error, newCategory } = shortOf(cells, cell, categoryIdOf);
    const reason = error || duplicateReason(short, inFile, taken);
    if (reason) {
      skipped.push({ row, reason });
      continue;
    }
    if (short.remoteId) inFile.remoteIds.add(short.remoteId.toLowerCase());
    inFile.urls.add(short.videoUrl.toLowerCase());
    // Created only for rows that will be added, so a skipped row leaves no empty category behind.
    if (newCategory) {
      const key = newCategory.toLowerCase();
      if (!created.has(key)) created.set(key, await categories.create({ name: newCategory, avatar: "" }));
      short.categoryId = created.get(key);
    }
    accepted.push(short);
  }

  const added = accepted.length ? await shorts.insertMany(accepted, sourceName) : 0;
  const thumbnails = added && uploadThumbnails ? thumbnailUploads.enqueue(accepted.map(({ videoUrl, thumbnail }) => ({ id: videoUrl, thumbnail }))) : 0;
  return { added, skipped, raced: accepted.length - added, thumbnails, items: accepted };
}

module.exports = { importCsv, thumbnailUploads };
