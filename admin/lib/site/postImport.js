const crypto = require("node:crypto");
const { HTTP_URL } = require("./inputs");
const { readCsv, parseViews, parseCreatedAt } = require("./csv");
const { parseDuration } = require("./media");
const posts = require("./posts");
const categories = require("./categories");
const { createThumbnailUploads } = require("./thumbnailUploads");

const thumbnailUploads = createThumbnailUploads({ name: "content", replaceThumbnail: posts.replaceThumbnail });

const FIELDS = ["title", "description", "realUrl", "thumbnail", "category", "duration", "views", "createdAt", "postTag", "realUrlType", "runWorkflow", "enabled", "accessLevel"];
const HEADER_NAMES = {
  title: ["title", "name"],
  description: ["description", "desc", "summary", "caption"],
  realUrl: ["real_url", "url", "link", "video_url", "stream_url"],
  thumbnail: ["thumbnail", "thumb", "thumbnail_url", "image", "poster"],
  category: ["category", "category_name", "category_id"],
  duration: ["duration", "length", "duration_seconds"],
  views: ["views", "view_count", "views_count", "plays"],
  createdAt: ["created_at", "created", "date", "upload_date", "uploaded_at", "published_at"],
  postTag: ["post_tag", "tag", "slug"],
  realUrlType: ["real_url_type", "url_type", "type"],
  runWorkflow: ["run_workflow", "workflow"],
  enabled: ["enabled", "is_enabled", "live", "visible"],
  accessLevel: ["access_level"],
};
// Same limits as the Content form and the resources columns.
const MAX = { title: 200, description: 2000, thumbnail: 1000, realUrl: 2000 };
const YES = /^(1|true|yes|y|on|live|enabled)$/i;
const NO = /^(0|false|no|n|off|disabled|hidden)$/i;

function parseSwitch(raw, blank) {
  if (!raw) return blank;
  if (YES.test(raw)) return true;
  if (NO.test(raw)) return false;
  return null;
}

/** For a short, which has one category: its id, null when blank, or false when no category matches. */
async function categoryLookup() {
  const all = await categories.list();
  const byId = new Map(all.map((c) => [String(c.id), c.id]));
  const byName = new Map(all.map((c) => [c.name.trim().toLowerCase(), c.id]));
  return (raw) => (raw ? (byId.get(raw) ?? byName.get(raw.toLowerCase()) ?? false) : null);
}

async function categoriesLookup() {
  const all = await categories.list();
  return (raw) => categories.idsFromText(raw, all);
}

function postOf(cells, cell, categoryIdsOf) {
  const title = cell(cells, "title", MAX.title);
  const description = cell(cells, "description", MAX.description);
  const realUrl = cell(cells, "realUrl", MAX.realUrl + 1);
  const thumbnail = cell(cells, "thumbnail", MAX.thumbnail + 1);
  const categoryText = cell(cells, "category", 1000);
  const durationText = cell(cells, "duration", 12);
  const viewsText = cell(cells, "views", 32);
  const createdText = cell(cells, "createdAt", 40);
  const postTag = cell(cells, "postTag", 65);
  const typeText = cell(cells, "realUrlType", 16).toLowerCase();
  const workflowText = cell(cells, "runWorkflow", 16);
  const enabledText = cell(cells, "enabled", 16);
  const accessText = cell(cells, "accessLevel", 16).toLowerCase();

  const { ids: categoryIds, unknown: unknownCategory } = categoryIdsOf(categoryText);
  const durationSeconds = parseDuration(durationText);
  const views = parseViews(viewsText);
  const createdAt = parseCreatedAt(createdText);
  const runWorkflow = parseSwitch(workflowText, false);
  const enabled = parseSwitch(enabledText, true);

  if (!title) return { error: "title is empty" };
  if (!description) return { error: "description is empty" };
  if (!realUrl) return { error: "real_url is empty" };
  if (!HTTP_URL.test(realUrl)) return { error: "real_url must start with http:// or https://" };
  if (realUrl.length > MAX.realUrl) return { error: `real_url is longer than ${MAX.realUrl} characters` };
  if (thumbnail && !HTTP_URL.test(thumbnail)) return { error: "thumbnail must start with http:// or https://" };
  if (thumbnail.length > MAX.thumbnail) return { error: `thumbnail is longer than ${MAX.thumbnail} characters` };
  if (postTag && !posts.isValidTag(postTag)) return { error: `post_tag “${postTag}” must be 1-64 letters, digits, dots, underscores or hyphens` };
  if (unknownCategory) return { error: `no category is named “${unknownCategory}”` };
  if (Number.isNaN(durationSeconds)) return { error: `duration “${durationText}” isn't seconds, m:ss or h:mm:ss` };
  if (views === null) return { error: `views “${viewsText}” isn't a whole number` };
  if (createdAt === false) return { error: `created_at “${createdText}” isn't a date like 2026-11-28 14:30:00 or a Unix timestamp` };
  if (typeText && !posts.REAL_URL_TYPES.includes(typeText)) return { error: `real_url_type “${typeText}” must be player or iframe` };
  if (runWorkflow === null) return { error: `run_workflow “${workflowText}” isn't yes or no` };
  if (enabled === null) return { error: `enabled “${enabledText}” isn't yes or no` };
  if (accessText && !posts.ACCESS_LEVELS.includes(accessText)) return { error: `access_level “${accessText}” must be default, free or pro` };

  return {
    post: { postTag, title, description, realUrl, thumbnail, categoryIds, durationSeconds, views, createdAt, realUrlType: typeText || "player", runWorkflow, enabled, accessLevel: accessText || "default" },
  };
}

// Slug of the title, with -2, -3 ... appended until it's free in the database and in the file.
// A title with no Latin letters or digits (e.g. Devanagari) gets a random tag instead.
function freeTag(title, isUsed) {
  const root = posts.slugify(title);
  if (!root) {
    let random;
    do random = `p-${crypto.randomBytes(4).toString("hex")}`;
    while (isUsed(random));
    return random;
  }
  let candidate = root;
  for (let counter = 2; isUsed(candidate); counter += 1) {
    const suffix = `-${counter}`;
    candidate = root.slice(0, 64 - suffix.length) + suffix;
  }
  return candidate;
}

function claimTag(post, inFile, taken) {
  if (!post.postTag) {
    post.postTag = freeTag(post.title, (tag) => taken.tags.has(tag) || inFile.tags.has(tag));
    return "";
  }
  const tag = post.postTag.toLowerCase();
  if (inFile.tags.has(tag)) return `post_tag “${post.postTag}” appears earlier in the file`;
  if (taken.tags.has(tag)) return `post_tag “${post.postTag}” already exists`;
  return "";
}

/**
 * Adds a post to Content for each CSV record, at the top of the list in the file's order. Only title, description
 * and real_url are required. Thumbnails are then uploaded to our image host in the background and the posts
 * switched to the hosted URLs.
 */
async function importCsv(csv) {
  const { rows, cell } = readCsv(csv, { fields: FIELDS, headerNames: HEADER_NAMES, required: ["title", "description", "realUrl"], noun: "post" });

  const [taken, categoryIdsOf] = await Promise.all([posts.takenTagsAndUrls(), categoriesLookup()]);
  const inFile = { tags: new Set(), urls: new Set() };
  const added = [];
  const skipped = [];
  for (const { cells, row } of rows) {
    const { post, error } = postOf(cells, cell, categoryIdsOf);
    let reason = error;
    if (!reason && inFile.urls.has(post.realUrl)) reason = "real_url appears earlier in the file";
    if (!reason && taken.urls.has(post.realUrl)) reason = "real_url is already used by another post";
    reason ||= claimTag(post, inFile, taken);
    if (reason) {
      skipped.push({ row, reason });
      continue;
    }
    inFile.tags.add(post.postTag.toLowerCase());
    inFile.urls.add(post.realUrl);
    added.push(post);
  }

  const count = added.length ? await posts.insertMany(added) : 0;
  const thumbnails = count ? thumbnailUploads.enqueue(added.map(({ postTag, thumbnail }) => ({ id: postTag, thumbnail }))) : 0;
  return { added: count, skipped, raced: added.length - count, thumbnails, items: added };
}

module.exports = { importCsv, thumbnailUploads, categoryLookup, parseSwitch };
