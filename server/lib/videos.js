const { getPool } = require("./db");
const shareLinks = require("./shareLinks");
const thumbnailSizes = require("./thumbnailSizes");

const TAG_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;
const LIST_TTL_MS = 60 * 1000;
const COLUMNS = `r.post_tag, r.title, r.thumbnail, r.description, r.real_url, r.real_url_type, r.run_workflow, r.access_level, r.preview_tag,
  r.views, r.duration_seconds, r.created_at, r.category_id, c.name AS category_name, c.avatar AS category_avatar, c.is_pro AS category_pro,
  ${thumbnailSizes.smallColumn()},
  ${thumbnailSizes.smallOf("c.avatar")} AS category_avatar_small, ${shareLinks.codeColumn("video", "r.post_tag")}`;

const isValidTag = (tag) => typeof tag === "string" && TAG_PATTERN.test(tag);

function slugify(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

const toCategory = (row) => ({ id: row.id, name: row.name, slug: slugify(row.name), avatar: row.avatar_small || row.avatar || "", pro: Boolean(row.is_pro) });

function toVideo(row, links = []) {
  const main = row.category_id
    ? { id: row.category_id, name: row.category_name, slug: slugify(row.category_name), avatar: row.category_avatar_small || row.category_avatar || "" }
    : null;
  const categories = main ? [main, ...links.filter((category) => category.id !== main.id)] : links;
  return {
    tag: row.post_tag,
    shareCode: row.share_code || "",
    title: row.title,
    thumbnail: row.thumbnail || "",
    thumbnailSmall: row.thumbnail_small || "",
    description: row.description || "",
    realUrl: row.real_url,
    realUrlType: row.real_url_type === "iframe" ? "iframe" : "player",
    runWorkflow: Boolean(row.run_workflow),
    accessLevel: ["free", "pro"].includes(row.access_level) ? row.access_level : "default",
    previewTag: row.preview_tag || "",
    // Any Pro category makes a post Pro unless the post says otherwise.
    categoryPro: Boolean(row.category_pro) || links.some((category) => category.pro),
    views: Number(row.views) || 0,
    durationSeconds: row.duration_seconds || null,
    createdAt: row.created_at,
    category: main,
    // The main category first; only the server uses the list, to find a video on each of its category pages.
    categories: categories.map(({ pro, ...category }) => category),
  };
}

/**
 * Works out who may play each video. A Pro video (set on the post, or by a Pro category unless the post is set Free)
 * may name a free version: that one is always free, is left out of the lists (the Pro video's card stands for both),
 * and is what a viewer without Pro plays instead. Both show the pair's views added together; the admin keeps each count.
 */
function withAccess(videos) {
  const byTag = new Map(videos.map((video) => [video.tag, video]));
  const ownPro = (video) => video.accessLevel === "pro" || (video.accessLevel === "default" && video.categoryPro);
  const fullOf = new Map();
  for (const video of videos) {
    if (ownPro(video) && video.previewTag !== video.tag && byTag.has(video.previewTag)) fullOf.set(video.previewTag, video);
  }
  return videos.map((video) => {
    const full = fullOf.get(video.tag);
    const pro = !full && ownPro(video);
    // Two Pro videos may name the same free version; it belongs to one of them.
    const free = pro && fullOf.get(video.previewTag) === video ? byTag.get(video.previewTag) : null;
    const partner = free || full;
    return {
      ...video,
      views: video.views + (partner?.views || 0),
      pro,
      freeVersion: free ? { tag: free.tag, title: free.title, durationSeconds: free.durationSeconds } : null,
      fullVersion: full ? { tag: full.tag } : null,
    };
  });
}

// The real URL and how access is decided never leave the server; everything else is safe to hand to the browser.
function publicVideo({ realUrl, realUrlType, runWorkflow, accessLevel, previewTag, categoryPro, categories, freeVersion, fullVersion, ...video }) {
  return { ...video, preview: freeVersion ? { durationSeconds: freeVersion.durationSeconds } : null };
}

const canPlay = (video, member) => !video.pro || member?.role === "pro";

// Edits made in linkproxy show up within LIST_TTL_MS. A failed refresh keeps serving the old list.
let cached = null;
let loading = null;

async function loadEnabled() {
  const [{ rows }, { rows: links }] = await Promise.all([
    getPool().query(
      `SELECT ${COLUMNS} FROM resources r LEFT JOIN categories c ON c.id = r.category_id ${thumbnailSizes.join("r.thumbnail")}
       WHERE r.is_enabled ORDER BY r.sort_order ASC, r.created_at DESC`
    ),
    getPool().query(
      `SELECT rc.post_tag, c.id, c.name, c.avatar, c.is_pro, ${thumbnailSizes.smallOf("c.avatar")} AS avatar_small
       FROM resource_categories rc JOIN categories c ON c.id = rc.category_id ORDER BY rc.position ASC, LOWER(c.name) ASC`
    ),
  ]);
  const byTag = new Map();
  for (const link of links) {
    if (!byTag.has(link.post_tag)) byTag.set(link.post_tag, []);
    byTag.get(link.post_tag).push(toCategory(link));
  }
  return withAccess(rows.map((row) => toVideo(row, byTag.get(row.post_tag))));
}

// Every enabled video, free versions of Pro videos included.
async function loadAll() {
  if (cached && Date.now() - cached.loadedAt < LIST_TTL_MS) return cached.videos;
  loading ||= loadEnabled()
    .then((videos) => {
      cached = { videos, listed: videos.filter((video) => !video.fullVersion), loadedAt: Date.now() };
      return videos;
    })
    .catch((err) => {
      if (!cached) throw err;
      console.error(`video list refresh failed: ${err.message}`);
      cached.loadedAt = Date.now();
      return cached.videos;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** The videos shown in lists, feeds and Up next. */
async function listEnabled() {
  await loadAll();
  return cached.listed;
}

async function get(tag) {
  if (!isValidTag(tag)) return null;
  return (await loadAll()).find((video) => video.tag === tag) || null;
}

/** Reads the list again when it doesn't have `tag` yet, so a video just added opens at once. */
async function ensureListed(tag) {
  if (await get(tag)) return;
  if (cached) cached.loadedAt = 0;
  await loadAll();
}

const PAGE_SIZE = 40;
const MAX_PAGE_SIZE = 100;

const matchesQuery = (video, needle) =>
  [video.title, video.description, ...video.categories.map((category) => category.name)].join(" ").toLowerCase().includes(needle);

// A channel's picture is its category avatar; without one the sites show the name's first letter.
function channelsOf(all) {
  const channels = new Map();
  for (const video of all) {
    for (const category of video.categories) {
      const known = channels.get(category.name);
      if (!known) channels.set(category.name, { name: category.name, slug: category.slug, avatar: category.avatar, count: 1 });
      else known.count += 1;
    }
  }
  return [...channels.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * One page of the catalogue, filtered by search words and a channel (by name) or category (by slug); `channels` always
 * lists every channel in `all`. `ordered` is the list to page through (the home feed passes its ranking). A category's
 * videos come most viewed first.
 */
function pageOf(all, { page, pageSize, q, channel, category } = {}, ordered = all) {
  const size = Math.min(Math.max(Math.floor(Number(pageSize)) || PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const needle = String(q ?? "").trim().toLowerCase();
  const channelName = String(channel ?? "");
  const categorySlug = String(category ?? "");
  const matching = ordered.filter(
    (video) =>
      (!channelName || video.categories.some((item) => item.name === channelName)) &&
      (!categorySlug || video.categories.some((item) => item.slug === categorySlug)) &&
      (!needle || matchesQuery(video, needle))
  );
  if (categorySlug) matching.sort((a, b) => b.views - a.views);
  const pages = Math.max(Math.ceil(matching.length / size), 1);
  const current = Math.min(Math.max(Math.floor(Number(page)) || 1, 1), pages);
  return {
    videos: matching.slice((current - 1) * size, current * size),
    page: current,
    pages,
    pageSize: size,
    total: matching.length,
    channels: channelsOf(all),
  };
}

async function addView(tag) {
  await getPool().query("UPDATE resources SET views = views + 1 WHERE post_tag = ?", [tag]);
}

module.exports = { listEnabled, get, ensureListed, pageOf, addView, publicVideo, canPlay, isValidTag };
