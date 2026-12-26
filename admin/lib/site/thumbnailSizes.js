const db = require("./db");

// Workflows are wired by hand, so take the first sensible key; `url` is the full-size image.
const FULL_KEYS = ["url", "thumbnail", "link", "image", "file", "result"];
const SMALL_KEYS = ["thumbnailUrl", "smallUrl", "small"];
const MAX_URL_LENGTH = 2048;

const httpUrl = (value) => (typeof value === "string" && /^https?:\/\//i.test(value.trim()) ? value.trim() : "");

const hashOf = (value) => `sha256(convert_to(${value}, 'UTF8'))`;

function firstUrl(result, keys) {
  if (!result || typeof result !== "object") return "";
  for (const key of keys) {
    const value = result[key];
    const url = httpUrl(value && typeof value === "object" ? value.url : value);
    if (url) return url;
  }
  return "";
}

/** The full-size and small URLs in an "Upload thumbnail" result; `small` is "" when the workflow returned only one. */
const urlsOf = (result) => ({ full: firstUrl(result, FULL_KEYS), small: firstUrl(result, SMALL_KEYS) });

/** SQL for the small copy of the image URL in `column`, or NULL when none was uploaded. */
const smallOf = (column) => `(SELECT small_url FROM thumbnail_sizes WHERE url_hash = ${hashOf(column)})`;

/** Records the pair (the API server joins on it) so every post, short or Terabox video using `fullUrl` as its thumbnail gets `smallUrl` in lists. */
async function remember(fullUrl, smallUrl) {
  if (!db.configured || !fullUrl || !smallUrl || fullUrl === smallUrl) return;
  if (fullUrl.length > MAX_URL_LENGTH || smallUrl.length > MAX_URL_LENGTH) return;
  await db.getPool().query(
    `INSERT INTO thumbnail_sizes (url_hash, full_url, small_url) VALUES (${hashOf("?")}, ?, ?)
     ON CONFLICT (url_hash) DO UPDATE SET small_url = EXCLUDED.small_url, saved_at = NOW()`,
    [fullUrl, fullUrl, smallUrl]
  );
}

/** Like `remember`, but logs a failure instead of throwing: the upload itself still worked. */
function rememberQuietly(fullUrl, smallUrl) {
  return remember(fullUrl, smallUrl).catch((err) => console.error(`thumbnail sizes: ${err.message}`));
}

module.exports = { smallOf, urlsOf, rememberQuietly };
