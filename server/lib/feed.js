const { getPool } = require("./db");
const history = require("./history");

const DAY_MS = 24 * 60 * 60 * 1000;
const VISIT_DAYS = 30;
const VISIT_LIMIT = 300;
const FEED_TTL_MS = 10 * 60 * 1000;
const MAX_CACHED_FEEDS = 5000;

const WEIGHTS = { popularity: 0.35, trending: 0.35, freshness: 0.3 };
const FRESHNESS_DAYS = 10;
const AFFINITY_BOOST = 0.8;
// Each older watch counts this much less than the one after it when working out favourite categories.
const AFFINITY_RECENCY = 0.97;
const JITTER = 0.3;
// Watched videos leave the feed, unless that would leave less than a page to show.
const MIN_UNWATCHED = 40;
// Hard cap so one bulk import can't fill the feed: at most this many of a category in any run of this many cards.
const DIVERSITY_WINDOW = 10;
const MAX_PER_WINDOW = 2;
const REPEAT_DECAY = 0.5;

const UP_NEXT_LIMIT = 12;
const UP_NEXT_WEIGHTS = { similar: 0.45, quality: 0.3, affinity: 0.15, chance: 0.25 };
// The share of Up next drawn from the same category is picked afresh each time, so it isn't always the same mix.
const SAME_CATEGORY_SHARE = { min: 0.35, max: 0.7 };
const PER_OTHER_CATEGORY = 3;
const SAME_CATEGORY_BONUS = 0.5;
const MAX_SAME_IN_A_ROW = 2;
const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "this", "that", "you", "your", "are", "was", "its", "how", "what", "who",
  "video", "videos", "full", "new", "part", "episode", "official", "latest",
]);

const VISITOR_PATTERN = /^[a-z0-9]{8,32}$/i;

// Watch pages: /r/<tag> on the videos site, /videos/?v=<tag> on the blogsite.
function tagFromPath(path) {
  const [pathname, search = ""] = String(path || "").split("?");
  const short = /^\/r\/([^/]+)\/?$/.exec(pathname);
  try {
    if (short) return decodeURIComponent(short[1]);
    if (/^\/videos\/?$/.test(pathname)) return new URLSearchParams(search).get("v");
  } catch {
    return null;
  }
  return null;
}

/** Watch pages in `visits`: the only history a videos-site visitor has, and a member's from before watch_history. */
async function visitedTags({ visitorId, accountId }) {
  const who = [];
  const args = [];
  if (visitorId) {
    who.push("visitor_id = ?");
    args.push(visitorId);
  }
  if (accountId) {
    who.push("account_id = ?");
    args.push(accountId);
  }
  if (!who.length) return [];
  const [rows] = await getPool().query(
    `SELECT path FROM visits
     WHERE (${who.join(" OR ")}) AND created_at > NOW() - INTERVAL ? DAY AND (path LIKE '/r/%' OR path LIKE '/videos/%v=%')
     ORDER BY created_at DESC LIMIT ?`,
    [...args, VISIT_DAYS, VISIT_LIMIT]
  );
  return rows.map((row) => tagFromPath(row.path)).filter(Boolean);
}

const normalizeViewer = ({ visitorId, accountId } = {}) => ({
  visitorId: VISITOR_PATTERN.test(visitorId || "") ? visitorId : null,
  accountId: accountId || null,
});

const categoryKey = (video) => video.category?.slug || "";

/** What the viewer has watched (newest first) and how much each category leans their way, summing to 1. */
async function profileOf(viewer, all) {
  const failed = (what) => (err) => {
    console.error(`${what} failed: ${err.message}`);
    return [];
  };
  const [watches, visited] = await Promise.all([
    history.recent(viewer.accountId).catch(failed("watch history")),
    visitedTags(viewer).catch(failed("visit history")),
  ]);
  const tags = [...new Set([...watches.filter((w) => w.kind === "video").map((w) => w.key), ...visited])];

  const byTag = new Map(all.map((video) => [video.tag, video]));
  const affinity = new Map();
  let total = 0;
  tags.forEach((tag, i) => {
    const key = byTag.has(tag) ? categoryKey(byTag.get(tag)) : "";
    if (!key) return;
    const weight = AFFINITY_RECENCY ** i;
    affinity.set(key, (affinity.get(key) || 0) + weight);
    total += weight;
  });
  for (const [key, weight] of affinity) affinity.set(key, weight / total);
  return { watched: new Set(tags), affinity };
}

// The catalogue array is replaced each time it reloads, so its scores are worked out once per load.
const qualityCache = new WeakMap();

/** Popularity, trending and freshness for each video, 0–1, by tag. */
function qualityOf(all) {
  if (qualityCache.has(all)) return qualityCache.get(all);
  const now = Date.now();
  const stats = all.map((video) => {
    const ageDays = Math.max((now - new Date(video.createdAt || 0).getTime()) / DAY_MS, 0);
    return { video, ageDays, total: Math.log1p(video.views), rate: Math.log1p(video.views / (ageDays + 1)) };
  });
  const maxTotal = stats.reduce((max, s) => Math.max(max, s.total), 1);
  const maxRate = stats.reduce((max, s) => Math.max(max, s.rate), 1);
  const quality = new Map(
    stats.map(({ video, ageDays, total, rate }) => [
      video.tag,
      WEIGHTS.popularity * (total / maxTotal) + WEIGHTS.trending * (rate / maxRate) + WEIGHTS.freshness * Math.exp(-ageDays / FRESHNESS_DAYS),
    ])
  );
  qualityCache.set(all, quality);
  return quality;
}

// FNV-1a, so a viewer's shuffle stays the same from page to page for the day.
function seededRandom(seed, tag) {
  let hash = 0x811c9dc5;
  for (const char of `${seed}:${tag}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 0x100000000;
}

function scoreForFeed(videos, quality, affinity, seed) {
  return videos.map((video) => {
    let value = quality.get(video.tag) || 0;
    value *= 1 + AFFINITY_BOOST * (affinity.get(categoryKey(video)) || 0);
    value *= 1 - JITTER / 2 + JITTER * seededRandom(seed, video.tag);
    return { video, value };
  });
}

/**
 * Greedy re-rank. A category can't show twice in a row or more than MAX_PER_WINDOW times in DIVERSITY_WINDOW cards;
 * among the rest, each pick is the best video once its category is discounted for how often it was just shown.
 * The rules give way only when no other category has videos left.
 */
function diversify(scored) {
  const groups = new Map();
  for (const item of scored) {
    const key = categoryKey(item.video);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const queues = [...groups].map(([key, items]) => ({ key, items: items.sort((a, b) => b.value - a.value), next: 0 }));

  const ordered = [];
  const recent = [];
  const recentCount = new Map();
  while (ordered.length < scored.length) {
    let best = null;
    let bestRank = null;
    for (const queue of queues) {
      if (queue.next >= queue.items.length) continue;
      // Uncategorised videos have nothing in common, so they aren't held back as a group.
      const repeats = queue.key ? recentCount.get(queue.key) || 0 : 0;
      const last = Boolean(queue.key) && queue.key === recent[recent.length - 1];
      const blocked = last || repeats >= MAX_PER_WINDOW;
      const rank = { blocked, last, repeats, value: queue.items[queue.next].value * REPEAT_DECAY ** repeats };
      if (!bestRank || isBetter(rank, bestRank)) [best, bestRank] = [queue, rank];
    }
    ordered.push(best.items[best.next++].video);
    recent.push(best.key);
    recentCount.set(best.key, (recentCount.get(best.key) || 0) + 1);
    if (recent.length > DIVERSITY_WINDOW) {
      const dropped = recent.shift();
      recentCount.set(dropped, recentCount.get(dropped) - 1);
    }
  }
  return ordered;
}

// Allowed beats blocked; between blocked ones, avoid a repeat in a row first, then the category shown most lately.
function isBetter(a, b) {
  if (a.blocked !== b.blocked) return !a.blocked;
  if (a.blocked && a.last !== b.last) return !a.last;
  if (a.blocked && a.repeats !== b.repeats) return a.repeats < b.repeats;
  return a.value > b.value;
}

const feeds = new Map();

function remember(key, tags) {
  if (feeds.size >= MAX_CACHED_FEEDS) feeds.delete(feeds.keys().next().value);
  feeds.set(key, { tags, at: Date.now() });
}

/** Drops an account's kept feed, so a video it just watched leaves the feed straight away. */
function forget(accountId) {
  if (!accountId) return;
  for (const key of feeds.keys()) if (key.startsWith(`${accountId}|`)) feeds.delete(key);
}

/**
 * The home feed for one viewer: popular, trending and new videos, nudged toward the categories they watch, without
 * what they've already watched, and no category allowed to crowd the rest out. Kept for FEED_TTL_MS so paging is stable.
 */
async function rankFor(all, viewerInput) {
  const viewer = normalizeViewer(viewerInput);
  const day = new Date().toISOString().slice(0, 10);
  const key = `${viewer.accountId || ""}|${viewer.visitorId || ""}|${day}`;

  const entry = feeds.get(key);
  if (!entry || Date.now() - entry.at > FEED_TTL_MS) {
    const { watched, affinity } = await profileOf(viewer, all);
    const quality = qualityOf(all);
    const rank = (videos) => diversify(scoreForFeed(videos, quality, affinity, key));
    const ranked = rank(all.filter((video) => !watched.has(video.tag)));
    if (ranked.length < MIN_UNWATCHED) ranked.push(...rank(all.filter((video) => watched.has(video.tag))));
    remember(key, ranked.map((video) => video.tag));
    return ranked;
  }

  // The catalogue reloads every minute; serve its current copies, dropping videos removed since.
  const byTag = new Map(all.map((video) => [video.tag, video]));
  return entry.tags.map((tag) => byTag.get(tag)).filter(Boolean);
}

const wordsCache = new WeakMap();

function titleWords(video) {
  if (!wordsCache.has(video)) {
    const words = String(video.title || "").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
    wordsCache.set(video, new Set(words.filter((word) => word.length >= 3 && !/^\d+$/.test(word) && !STOP_WORDS.has(word))));
  }
  return wordsCache.get(video);
}

function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / (a.size + b.size - shared);
}

/** Keeps the order, except that no more than MAX_SAME_IN_A_ROW same-category picks run together while others are left. */
function interleave(items) {
  const same = items.filter((item) => item.same);
  const others = items.filter((item) => !item.same);
  const ordered = [];
  let run = 0;
  while (same.length || others.length) {
    const takeOther = others.length && (!same.length || run >= MAX_SAME_IN_A_ROW || items.indexOf(others[0]) < items.indexOf(same[0]));
    const item = takeOther ? others.shift() : same.shift();
    run = item.same ? run + 1 : 0;
    ordered.push(item);
  }
  return ordered;
}

/**
 * What to watch after `video`: mostly close matches (same category, similar title), mixed with good videos from the
 * viewer's favourite categories and some from elsewhere. It shifts a little on every open, so it never feels fixed.
 */
async function upNextFor(video, all, viewerInput, limit = UP_NEXT_LIMIT) {
  const { watched, affinity } = await profileOf(normalizeViewer(viewerInput), all);
  const quality = qualityOf(all);
  const words = titleWords(video);
  const sameKey = categoryKey(video);

  const scored = all
    .filter((item) => item.tag !== video.tag)
    .map((item) => {
      const same = Boolean(sameKey) && categoryKey(item) === sameKey;
      // `order` leaves out the category bonus: it decides what gets in, not where, so matches and others mix.
      const order =
        UP_NEXT_WEIGHTS.similar * 0.8 * overlap(words, titleWords(item)) +
        UP_NEXT_WEIGHTS.quality * (quality.get(item.tag) || 0) +
        UP_NEXT_WEIGHTS.affinity * (affinity.get(categoryKey(item)) || 0) +
        UP_NEXT_WEIGHTS.chance * Math.random();
      const value = order + (same ? UP_NEXT_WEIGHTS.similar * SAME_CATEGORY_BONUS : 0);
      return { video: item, same, value, order, seen: watched.has(item.tag) };
    })
    // Already-watched videos come only after everything else has been offered.
    .sort((a, b) => a.seen - b.seen || b.value - a.value);

  const share = SAME_CATEGORY_SHARE.min + Math.random() * (SAME_CATEGORY_SHARE.max - SAME_CATEGORY_SHARE.min);
  const sameCap = Math.round(limit * share);
  const picked = [];
  const perCategory = new Map();
  for (const item of scored) {
    if (picked.length >= limit) break;
    const key = categoryKey(item.video);
    const count = perCategory.get(key) || 0;
    if (item.same ? count >= sameCap : key && count >= PER_OTHER_CATEGORY) continue;
    picked.push(item);
    perCategory.set(key, count + 1);
  }
  // Too few other categories to fill the list: top it up with the best of what was held back.
  for (const item of scored) {
    if (picked.length >= limit) break;
    if (!picked.includes(item)) picked.push(item);
  }
  return interleave(picked.sort((a, b) => a.seen - b.seen || b.order - a.order)).map((item) => item.video);
}

module.exports = { rankFor, upNextFor, forget, tagFromPath };
