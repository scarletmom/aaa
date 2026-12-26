const fs = require("node:fs");
const path = require("node:path");
const { getPool } = require("./db");

const SEEDED = "blog_posts_added";
const FIRST_POSTS = path.join(__dirname, "..", "content", "blog-posts.json");
const COLUMNS = "slug, title, summary, category, tags, author, image, image_alt, published_at, updated_at";
const LIVE = "is_published AND published_at <= NOW()";

const toSummary = (row) => ({
  slug: row.slug,
  title: row.title,
  summary: row.summary,
  category: row.category,
  tags: row.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
  author: row.author,
  image: row.image,
  imageAlt: row.image_alt,
  publishedAt: row.published_at,
  updatedAt: row.updated_at,
});

/** Published posts, newest first, without their text unless `withBody`. */
async function list({ withBody = false } = {}) {
  const { rows } = await getPool().query(`SELECT ${COLUMNS}${withBody ? ", body" : ""} FROM blog_posts WHERE ${LIVE} ORDER BY published_at DESC, id DESC`);
  return rows.map((row) => (withBody ? { ...toSummary(row), body: row.body } : toSummary(row)));
}

async function get(slug) {
  if (!/^[a-z0-9-]{1,100}$/.test(slug)) return null;
  const { rows } = await getPool().query(`SELECT ${COLUMNS}, body FROM blog_posts WHERE slug = ? AND ${LIVE}`, [slug]);
  return rows.length ? { ...toSummary(rows[0]), body: rows[0].body } : null;
}

/** Adds the guides the site already had, once per database, so posts deleted in the admin stay deleted. */
async function start() {
  const added = await getPool().transaction(async (tx) => {
    const { rowCount } = await tx.query("INSERT INTO server_settings (name, value) VALUES (?, 'yes') ON CONFLICT DO NOTHING", [SEEDED]);
    if (!rowCount) return 0;
    const posts = JSON.parse(fs.readFileSync(FIRST_POSTS, "utf8"));
    const rows = posts.map((post) => [
      post.slug, post.title, post.summary, post.category, post.tags.join(", "), post.author, post.image, post.imageAlt,
      post.body, true, new Date(post.publishedAt), new Date(post.publishedAt),
    ]);
    const result = await tx.query(
      `INSERT INTO blog_posts (slug, title, summary, category, tags, author, image, image_alt, body, is_published, published_at, updated_at)
       VALUES ? ON CONFLICT DO NOTHING`,
      [rows]
    );
    return result.rowCount;
  });
  if (added) console.log(`blog: added the first ${added} posts`);
}

module.exports = { list, get, start };
