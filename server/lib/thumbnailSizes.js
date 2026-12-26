// The admin records a row each time its "Upload thumbnail" workflow returns a small copy beside the full image.
const hashOf = (column) => `sha256(convert_to(${column}, 'UTF8'))`;

/** A LEFT JOIN that finds the small copy of `column`, read as `thumbnail_small`. */
const join = (column, alias = "ts") => `LEFT JOIN thumbnail_sizes ${alias} ON ${alias}.url_hash = ${hashOf(column)}`;
const smallColumn = (alias = "ts") => `${alias}.small_url AS thumbnail_small`;

/** The small copy of the image URL in `column` as a subquery, or NULL when none was uploaded. */
const smallOf = (column) => `(SELECT small_url FROM thumbnail_sizes WHERE url_hash = ${hashOf(column)})`;

module.exports = { join, smallColumn, smallOf };
