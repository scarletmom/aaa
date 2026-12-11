const { getPool, transaction } = require("./db");
const { isValidTag, ensureSchema, promoteNextCategory } = require("./posts");
const thumbnailSizes = require("./thumbnailSizes");

const SELECT = `SELECT c.id, c.name, c.avatar, c.is_pro, ${thumbnailSizes.smallOf("c.avatar")} AS avatar_small, COUNT(r.post_tag) AS post_count
  FROM categories c LEFT JOIN resource_categories rc ON rc.category_id = c.id LEFT JOIN resources r ON r.post_tag = rc.post_tag`;

function toCategory(row) {
  return { id: row.id, name: row.name, avatar: row.avatar, avatarSmall: row.avatar_small || "", isPro: Boolean(row.is_pro), postCount: Number(row.post_count) || 0 };
}

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function list() {
  await Promise.all([thumbnailSizes.ensureTable(), ensureSchema()]);
  const [rows] = await getPool().query(`${SELECT} GROUP BY c.id ORDER BY c.name ASC`);
  return rows.map(toCategory);
}

async function get(id) {
  const parsed = parseId(id);
  if (!parsed) return null;
  await Promise.all([thumbnailSizes.ensureTable(), ensureSchema()]);
  const [rows] = await getPool().query(`${SELECT} WHERE c.id = ? GROUP BY c.id`, [parsed]);
  return rows.length ? toCategory(rows[0]) : null;
}

async function memberTags(id) {
  await ensureSchema();
  const [rows] = await getPool().query(
    "SELECT r.post_tag FROM resource_categories rc JOIN resources r ON r.post_tag = rc.post_tag WHERE rc.category_id = ?",
    [id]
  );
  return rows.map((row) => row.post_tag);
}

async function nameTaken(name, exceptId = null) {
  const [rows] = await getPool().query("SELECT 1 FROM categories WHERE name = ? AND id <> ? LIMIT 1", [name, exceptId || 0]);
  return rows.length > 0;
}

async function create({ name, avatar, isPro = false }) {
  await ensureSchema();
  const [result] = await getPool().query("INSERT INTO categories (name, avatar, is_pro) VALUES (?, ?, ?)", [name, avatar, isPro ? 1 : 0]);
  return result.insertId;
}

async function update(id, { name, avatar, isPro = false }) {
  await ensureSchema();
  const [result] = await getPool().query("UPDATE categories SET name = ?, avatar = ?, is_pro = ? WHERE id = ?", [name, avatar, isPro ? 1 : 0, id]);
  return result.affectedRows > 0;
}

// Makes postTags exactly the category's members. Listed posts join it and keep their other categories (it becomes the
// main one of a post that had none); members not listed leave it, and if it was their main one, their next one takes over.
async function setPosts(id, postTags) {
  const tags = postTags.filter(isValidTag);
  await ensureSchema();
  await transaction(async (connection) => {
    if (!tags.length) {
      await connection.query("DELETE FROM resource_categories WHERE category_id = ?", [id]);
      await promoteNextCategory(connection, id);
      return;
    }
    await connection.query("DELETE FROM resource_categories WHERE category_id = ? AND post_tag NOT IN (?)", [id, tags]);
    await promoteNextCategory(connection, id, tags);
    await connection.query(
      `INSERT IGNORE INTO resource_categories (post_tag, category_id, position)
       SELECT r.post_tag, ?, (SELECT COALESCE(MAX(x.position) + 1, 0) FROM resource_categories x WHERE x.post_tag = r.post_tag)
       FROM resources r WHERE r.post_tag IN (?)`,
      [id, tags]
    );
    await connection.query("UPDATE resources SET category_id = ? WHERE category_id IS NULL AND post_tag IN (?)", [id, tags]);
  });
}

// Posts in a deleted category stay live; those it was the main category of move to their next one, or none.
async function remove(id) {
  await ensureSchema();
  return transaction(async (connection) => {
    await connection.query("DELETE FROM resource_categories WHERE category_id = ?", [id]);
    await promoteNextCategory(connection, id);
    const [result] = await connection.query("DELETE FROM categories WHERE id = ?", [id]);
    return result.affectedRows > 0;
  });
}

/**
 * Category ids for text naming one or more categories by name or id, separated by | or , (a name holding a comma still
 * matches when it is the whole text). `unknown` is the first part that names no category.
 */
function idsFromText(text, all) {
  const value = String(text ?? "").trim();
  if (!value) return { ids: [], unknown: "" };
  const byKey = new Map();
  for (const category of all) {
    byKey.set(String(category.id), category.id);
    byKey.set(category.name.trim().toLowerCase(), category.id);
  }
  const whole = byKey.get(value.toLowerCase());
  if (whole) return { ids: [whole], unknown: "" };
  const ids = [];
  for (const part of value.split(/[|,]/).map((item) => item.trim()).filter(Boolean)) {
    const id = byKey.get(part.toLowerCase());
    if (!id) return { ids: [], unknown: part };
    if (!ids.includes(id)) ids.push(id);
  }
  return { ids, unknown: "" };
}

/** Like idsFromText, but a name that matches no category creates one. An unmatched number is still an error. */
async function idsFromTextCreating(text) {
  const value = String(text ?? "").trim();
  if (!value) return [];
  const all = await list();
  const whole = idsFromText(value, all);
  if (!whole.unknown) return whole.ids;
  const byName = new Map(all.map((category) => [category.name.trim().toLowerCase(), category.id]));
  const ids = [];
  for (const part of value.split(/[|,]/).map((item) => item.trim()).filter(Boolean)) {
    const name = part.slice(0, 100);
    let id = idsFromText(part, all).ids[0] ?? byName.get(name.toLowerCase());
    if (!id) {
      if (/^\d+$/.test(part)) throw new Error(`No category has the id ${part}`);
      id = await create({ name, avatar: "" });
      byName.set(name.toLowerCase(), id);
    }
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

module.exports = { list, get, memberTags, nameTaken, create, update, setPosts, remove, parseId, idsFromText, idsFromTextCreating };
