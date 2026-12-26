const context = require("../context");

/** SQL column with the short address code of the video that `key` names: a post tag, or the id of a short or Terabox video. */
const codeColumn = (kind, key) => `(SELECT code FROM share_links WHERE kind = '${kind}' AND item_key = ${key}::text) AS share_code`;

/** The video's short address on the blogsite (https://iplays.link/euy2k), or "" when no blogsite is set. */
function urlOf(code) {
  const site = context.current().blogsiteUrl;
  return site && code ? `${site}/${code}` : "";
}

module.exports = { codeColumn, urlOf };
