// Plays a search result on the site. Its own link never leaves the server: a Delivery workflow turns it into the stream
// or page the player gets.
const photoSearch = require("./photoSearch");
const { FinderError } = require("./studio");
const { resolvedOnly } = require("./workflows");

// Opening a result resolves it, and the player asks for it a moment later; kept briefly so that's one workflow run.
const KEEP_MS = 60 * 1000;
const MAX_KEPT = 1000;
const opened = new Map();

async function resolve(searchId, resultId) {
  const result = await photoSearch.find(searchId, resultId);
  if (!result) throw new FinderError("This result isn't saved any more. Search again.", 404, "result_gone");
  try {
    return { result, media: await resolvedOnly(result.url, { iframe: /^iframe$/i.test(result.type) }) };
  } catch (err) {
    console.error(`search result ${searchId}/${resultId}: ${err.message}`);
    if (err.temporary) throw new FinderError("The video didn't load. Please try again.", 503, "try_again");
    throw new FinderError("This video can't be played right now. Try another one.", 502, "not_playable");
  }
}

/** `{ result, media }` for a saved result, with `media` as `playable` in workflows.js answers. */
function open(searchId, resultId) {
  const now = Date.now();
  const key = JSON.stringify([searchId, resultId]);
  const hit = opened.get(key);
  if (hit && hit.expiresAt > now) return hit.loading;

  if (opened.size >= MAX_KEPT) for (const [other, item] of opened) if (item.expiresAt <= now) opened.delete(other);
  if (opened.size >= MAX_KEPT) opened.delete(opened.keys().next().value);
  const entry = { loading: resolve(searchId, resultId), expiresAt: Infinity };
  opened.set(key, entry);
  entry.loading.then(
    () => (entry.expiresAt = Date.now() + KEEP_MS),
    () => opened.get(key) === entry && opened.delete(key)
  );
  return entry.loading;
}

module.exports = { open };
