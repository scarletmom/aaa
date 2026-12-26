const { getPool } = require("./db");

const CODE_PATTERN = /^(?=[a-z]*\d)[a-z0-9]{5,16}$/;

/** SQL column with the short address code of the video that `key` names: a post tag, or the id of a short or Terabox video. */
const codeColumn = (kind, key) => `(SELECT code FROM share_links WHERE kind = '${kind}' AND item_key = ${key}::text) AS share_code`;

/** The video a code opens, `{ kind, key }` as the site's addresses name it, or null when it isn't on the site. */
async function find(code) {
  if (!CODE_PATTERN.test(code)) return null;
  const { rows: [link] } = await getPool().query(
    `SELECT l.kind, COALESCE(r.post_tag, s.id::text, t.video_key) AS key FROM share_links l
     LEFT JOIN resources r ON l.kind = 'video' AND r.post_tag = l.item_key AND r.is_enabled
     LEFT JOIN shorts s ON s.id = CASE WHEN l.kind = 'short' THEN l.item_key::integer END AND s.is_enabled
     LEFT JOIN terabox_videos t ON t.id = CASE WHEN l.kind = 'terabox' THEN l.item_key::integer END AND t.terabox_url <> ''
     WHERE l.code = ?`,
    [code]
  );
  return link?.key ? { kind: link.kind, key: link.key } : null;
}

module.exports = { codeColumn, find };
