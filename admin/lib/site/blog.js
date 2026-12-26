const { getPool } = require("./db");
const { DUPLICATE_KEY } = require("./pg");
const { InputError, checked, trim, isOn } = require("./inputs");

const COLUMNS = "id, slug, title, summary, category, tags, author, image, image_alt, body, is_published, published_at, created_at, updated_at";
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// A cover can also be one of the site's own pictures, such as /covers/shorts-feed.svg.
const IMAGE = /^(https?:\/\/|\/(?!\/))/i;
const MAX_BODY = 100000;

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

const toPost = (row) => ({
  id: row.id,
  slug: row.slug,
  title: row.title,
  summary: row.summary,
  category: row.category,
  tags: row.tags,
  author: row.author,
  image: row.image,
  imageAlt: row.image_alt,
  body: row.body,
  published: Boolean(row.is_published),
  publishedAt: row.published_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

function input(body) {
  const publishedAt = body.publishedAt ? new Date(body.publishedAt) : new Date();
  const values = {
    slug: trim(body.slug, 100).toLowerCase(),
    title: trim(body.title, 200),
    summary: trim(body.summary, 400),
    category: trim(body.category, 40),
    tags: trim(body.tags, 300).split(",").map((tag) => tag.trim()).filter(Boolean).join(", "),
    author: trim(body.author, 80),
    image: trim(body.image, 1000),
    image_alt: trim(body.imageAlt, 300),
    body: trim(body.body, MAX_BODY),
    is_published: isOn(body.published),
    published_at: publishedAt,
  };
  const errors = {};
  if (!values.title) errors.title = "Title is required.";
  if (!values.slug) errors.slug = "Address is required.";
  else if (!SLUG.test(values.slug)) errors.slug = "Use lowercase letters, digits and single hyphens.";
  if (!values.summary) errors.summary = "Summary is required. Search engines show it under the title.";
  if (!values.body) errors.body = "Write something first.";
  if (values.image && !IMAGE.test(values.image)) errors.image = "Must start with http://, https:// or /.";
  if (Number.isNaN(publishedAt.getTime())) errors.publishedAt = "That isn't a date.";
  return checked(values, errors);
}

async function list({ withBody = false } = {}) {
  const { rows } = await getPool().query(`SELECT ${COLUMNS} FROM blog_posts ORDER BY published_at DESC, id DESC`);
  return rows.map((row) => (withBody ? toPost(row) : { ...toPost(row), body: undefined }));
}

async function get(id) {
  const parsed = parseId(id);
  if (!parsed) return null;
  const { rows } = await getPool().query(`SELECT ${COLUMNS} FROM blog_posts WHERE id = ?`, [parsed]);
  return rows.length ? toPost(rows[0]) : null;
}

async function write(sql, params) {
  try {
    const { rows } = await getPool().query(sql, params);
    return rows.length ? toPost(rows[0]) : null;
  } catch (err) {
    if (err.code === DUPLICATE_KEY) throw new InputError({ slug: "Another post already uses this address." });
    throw err;
  }
}

function create(body) {
  const values = input(body);
  const names = Object.keys(values);
  return write(
    `INSERT INTO blog_posts (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")}) RETURNING ${COLUMNS}`,
    Object.values(values)
  );
}

function update(id, body) {
  const values = input(body);
  const sets = Object.keys(values).map((name) => `${name} = ?`).join(", ");
  return write(`UPDATE blog_posts SET ${sets}, updated_at = NOW() WHERE id = ? RETURNING ${COLUMNS}`, [...Object.values(values), parseId(id) || 0]);
}

async function remove(id) {
  const { rowCount } = await getPool().query("DELETE FROM blog_posts WHERE id = ?", [parseId(id) || 0]);
  return rowCount > 0;
}

module.exports = { list, get, create, update, remove };
