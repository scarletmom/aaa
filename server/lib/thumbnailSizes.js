const { getPool } = require("./db");

// The admin records a row each time its "Upload thumbnail" workflow returns a small copy beside the full image.
// Both apps create the table; whichever starts first on a database makes it.
const CREATE_THUMBNAIL_SIZES = `
CREATE TABLE IF NOT EXISTS thumbnail_sizes (
  url_hash   BINARY(32)     NOT NULL,
  full_url   VARCHAR(2048)  NOT NULL,
  small_url  VARCHAR(2048)  NOT NULL,
  saved_at   TIMESTAMP(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (url_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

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

/** A LEFT JOIN that finds the small copy of `column`, read as `thumbnail_small`. */
const join = (column, alias = "ts") => `LEFT JOIN thumbnail_sizes ${alias} ON ${alias}.url_hash = UNHEX(SHA2(${column}, 256))`;
const smallColumn = (alias = "ts") => `${alias}.small_url AS thumbnail_small`;

/** The small copy of the image URL in `column` as a subquery, or NULL when none was uploaded. */
const smallOf = (column) => `(SELECT small_url FROM thumbnail_sizes WHERE url_hash = UNHEX(SHA2(${column}, 256)))`;

module.exports = { ensureTable, join, smallColumn, smallOf };
