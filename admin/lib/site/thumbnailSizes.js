const { configured, getPool } = require("./db");

// The API server joins on this to hand the sites the small copy of a thumbnail; it creates the same table.
const CREATE_THUMBNAIL_SIZES = `
CREATE TABLE IF NOT EXISTS thumbnail_sizes (
  url_hash   BINARY(32)     NOT NULL,
  full_url   VARCHAR(2048)  NOT NULL,
  small_url  VARCHAR(2048)  NOT NULL,
  saved_at   TIMESTAMP(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (url_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

// Workflows are wired by hand, so take the first sensible key; `url` is the full-size image.
const FULL_KEYS = ["url", "thumbnail", "link", "image", "file", "result"];
const SMALL_KEYS = ["thumbnailUrl", "smallUrl", "small"];
const MAX_URL_LENGTH = 2048;

const httpUrl = (value) => (typeof value === "string" && /^https?:\/\//i.test(value.trim()) ? value.trim() : "");

let tableReady = null;
function ensureTable() {
  tableReady ||= getPool()
    .query(CREATE_THUMBNAIL_SIZES)
    .catch((err) => {
      tableReady = null;
      throw err;
    });
  return tableReady;
}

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

/** SQL for the small copy of the image URL in `column`, or NULL when none was uploaded; call ensureTable() first. */
const smallOf = (column) => `(SELECT small_url FROM thumbnail_sizes WHERE url_hash = UNHEX(SHA2(${column}, 256)))`;

/** Records the pair so every post, short or Terabox video using `fullUrl` as its thumbnail gets `smallUrl` in lists. */
async function remember(fullUrl, smallUrl) {
  if (!configured || !fullUrl || !smallUrl || fullUrl === smallUrl) return;
  if (fullUrl.length > MAX_URL_LENGTH || smallUrl.length > MAX_URL_LENGTH) return;
  await ensureTable();
  await getPool().query(
    `INSERT INTO thumbnail_sizes (url_hash, full_url, small_url) VALUES (UNHEX(SHA2(?, 256)), ?, ?)
     ON DUPLICATE KEY UPDATE small_url = VALUES(small_url)`,
    [fullUrl, fullUrl, smallUrl]
  );
}

/** Like `remember`, but logs a failure instead of throwing: the upload itself still worked. */
function rememberQuietly(fullUrl, smallUrl) {
  return remember(fullUrl, smallUrl).catch((err) => console.error(`thumbnail sizes: ${err.message}`));
}

module.exports = { ensureTable, smallOf, urlsOf, rememberQuietly };
