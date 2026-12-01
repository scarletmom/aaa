const { getPool } = require("./db");

const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 30;
const HISTORY_LIMIT = 300;
const FEED_TTL_MS = 10 * 60 * 1000;
const MAX_CACHED_FEEDS = 5000;

const WEIGHTS = { popularity: 0.35, trending: 0.35, freshness: 0.3 };
const FRESHNESS_DAYS = 10;
const WATCHED_FACTOR = 0.15;
const AFFINITY_BOOST = 0.8;
const JITTER = 0.3;
// Hard cap so one bulk import can't fill the feed: at most this many of a category in any run of this many cards.
const DIVERSITY_WINDOW = 10;
const MAX_PER_WINDOW = 2;
const REPEAT_DECAY = 0.5;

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

/** Tags the viewer opened lately, newest first. */
async function watchHistory({ visitorId, accountId }) {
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
    [...args, HISTORY_DAYS, HISTORY_LIMIT]
  );
  return rows.map((row) => tagFromPath(row.path)).filter(Boolean);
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

const categoryKey = (video) => video.category?.slug || "";

function score(all, { history, seed, now }) {
  const watched = new Set(history);
  const affinity = new Map();
  const byTag = new Map(all.map((video) => [video.tag, video]));
  for (const tag of history) {
    const key = byTag.has(tag) ? categoryKey(byTag.get(tag)) : null;
    if (key) affinity.set(key, (affinity.get(key) || 0) + 1 / history.length);
  }

  const stats = all.map((video) => {
    const ageDays = Math.max((now - new Date(video.createdAt || 0).getTime()) / DAY_MS, 0);
    return { video, ageDays, total: Math.log1p(video.views), rate: Math.log1p(video.views / (ageDays + 1)) };
  });
  const maxTotal = stats.reduce((max, s) => Math.max(max, s.total), 1);
  const maxRate = stats.reduce((max, s) => Math.max(max, s.rate), 1);

  return stats.map(({ video, ageDays, total, rate }) => {
    let value =
      WEIGHTS.popularity * (total / maxTotal) +
      WEIGHTS.trending * (rate / maxRate) +
      WEIGHTS.freshness * Math.exp(-ageDays / FRESHNESS_DAYS);
    value *= 1 + AFFINITY_BOOST * (affinity.get(categoryKey(video)) || 0);
    if (watched.has(video.tag)) value *= WATCHED_FACTOR;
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

/**
 * The home feed for one viewer: popular, trending and new videos, nudged toward the categories they watch, with what
 * they've already seen sunk lower and no category allowed to crowd the rest out. Kept for FEED_TTL_MS so paging is stable.
 */
async function rankFor(all, { visitorId, accountId } = {}) {
  const viewer = {
    visitorId: VISITOR_PATTERN.test(visitorId || "") ? visitorId : null,
    accountId: accountId || null,
  };
  const day = new Date().toISOString().slice(0, 10);
  const key = `${viewer.accountId || ""}|${viewer.visitorId || ""}|${day}`;

  const entry = feeds.get(key);
  if (!entry || Date.now() - entry.at > FEED_TTL_MS) {
    const history = await watchHistory(viewer).catch((err) => {
      console.error(`watch history failed: ${err.message}`);
      return [];
    });
    const ranked = diversify(score(all, { history, seed: key, now: Date.now() }));
    remember(key, ranked.map((video) => video.tag));
    return ranked;
  }

  // The catalogue reloads every minute; serve its current copies, dropping videos removed since.
  const byTag = new Map(all.map((video) => [video.tag, video]));
  return entry.tags.map((tag) => byTag.get(tag)).filter(Boolean);
}

module.exports = { rankFor, tagFromPath };
