// Workspaces: one Studio for several projects. Each workspace has its own MySQL database (with the same
// tables as the default one, empty) and its own media folder. The list lives in the default database,
// each database URL encrypted with SECRETS_KEY, so a workspace is set up once and reconnects by itself.
const crypto = require("node:crypto");
const db = require("./site/db");
const context = require("./context");
const store = require("./store");
const variables = require("./variables");
const { ensureReelWorkflows } = require("./reels");
const { ensureTeraboxWorkflow } = require("./terabox");
const { masterKey, encrypt, decrypt } = require("./secretBox");

const { DEFAULT_ID, Workspace, defaultWorkspace } = context;

const REGISTRY_TABLE = "studio_workspaces";
const CREATE_REGISTRY = `
CREATE TABLE IF NOT EXISTS ${REGISTRY_TABLE} (
  id              VARCHAR(32)   NOT NULL,
  name            VARCHAR(80)   NOT NULL,
  database_url    TEXT          NOT NULL,
  site_url        VARCHAR(255)  NOT NULL DEFAULT '',
  blogsite_url    VARCHAR(255)  NOT NULL DEFAULT '',
  account_pepper  TEXT          NULL,
  created_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const MAX_NAME = 80;
const MAX_URL = 255;

class WorkspaceError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// id -> Workspace, in the order they were made. A workspace whose URL can't be decrypted keeps `error`.
const registered = new Map();

const mainPool = () => defaultWorkspace.run(() => db.getPool());
const secretName = (id, field) => `workspace:${id}:${field}`;

function setupProblem() {
  if (!defaultWorkspace.connection) return "Workspaces need the default database. Set DATABASE_URL in .env.";
  if (!masterKey()) return "Workspaces need SECRETS_KEY in .env, which encrypts each workspace's database URL.";
  return null;
}

// mysql2 rejects the ssl-mode parameter some hosts put in their URLs; TLS comes from MYSQL_CA_CERT / MYSQL_SSL.
function connectionFor(databaseUrl) {
  const url = new URL(databaseUrl);
  url.searchParams.delete("ssl-mode");
  return { uri: url.toString() };
}

function build({ id, name, databaseUrl, siteUrl, blogsiteUrl, accountPepper }) {
  const workspace = new Workspace({ id, name, connection: connectionFor(databaseUrl), siteUrl, blogsiteUrl, accountPepper });
  workspace.databaseUrl = databaseUrl;
  return workspace;
}

function fromRow(row) {
  const key = masterKey();
  const base = { id: row.id, name: row.name, siteUrl: row.site_url, blogsiteUrl: row.blogsite_url };
  try {
    if (!key) throw new Error("SECRETS_KEY is not set");
    const databaseUrl = decrypt(secretName(row.id, "database_url"), row.database_url, key);
    const accountPepper = row.account_pepper ? decrypt(secretName(row.id, "account_pepper"), row.account_pepper, key) : "";
    return Object.assign(build({ ...base, databaseUrl, accountPepper }), { createdAt: row.created_at });
  } catch (err) {
    console.error(`Workspace ${row.id} can't be opened: ${err.message}`);
    return Object.assign(new Workspace(base), {
      createdAt: row.created_at,
      error: "Its database URL can't be decrypted with the current SECRETS_KEY. Enter it again.",
    });
  }
}

async function init() {
  if (!defaultWorkspace.connection) return;
  await mainPool().query(CREATE_REGISTRY);
  const [rows] = await mainPool().query(`SELECT * FROM ${REGISTRY_TABLE} ORDER BY created_at, id`);
  registered.clear();
  for (const row of rows) registered.set(row.id, fromRow(row));
}

function find(id) {
  if (!id || id === DEFAULT_ID) return defaultWorkspace;
  return registered.get(id) || null;
}

/** Loads a workspace's workflows and variables the first time it is used. */
function ready(workspace) {
  if (workspace.error) return Promise.reject(new WorkspaceError(workspace.error, 503));
  return workspace.local("ready", () =>
    workspace
      .run(async () => {
        await store.init();
        await variables.init();
      })
      .catch((err) => {
        workspace.locals.delete("ready");
        throw err;
      })
  );
}

/** Express middleware that runs the rest of the request inside the workspace `pick(req)` names. */
function scope(pick) {
  return (req, res, next) => {
    const workspace = find(pick(req));
    if (!workspace) return res.status(404).json({ error: "That workspace doesn't exist any more.", code: "unknown_workspace" });
    ready(workspace).then(
      () => workspace.run(next),
      (err) =>
        res.status(503).json({ error: `Couldn't open the workspace “${workspace.name}”: ${err.message}`, code: "workspace_unavailable" })
    );
  };
}

function describeDatabase(connection) {
  if (!connection) return null;
  if (!connection.uri) return { host: connection.host, name: connection.database };
  try {
    const url = new URL(connection.uri);
    return { host: url.host, name: decodeURIComponent(url.pathname.replace(/^\//, "")) };
  } catch {
    return null;
  }
}

function toPublic(workspace) {
  return {
    id: workspace.id,
    name: workspace.name,
    isDefault: workspace.isDefault,
    siteUrl: workspace.siteUrl,
    blogsiteUrl: workspace.blogsiteUrl,
    database: describeDatabase(workspace.connection),
    hasAccountPepper: Boolean(workspace.accountPepper),
    pathPrefix: workspace.pathPrefix,
    error: workspace.error || null,
  };
}

const all = () => [defaultWorkspace, ...registered.values()];
const list = () => all().map(toPublic);

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24)
    .replace(/-+$/g, "");
}

function uniqueId(name) {
  const base = slugify(name) || crypto.randomBytes(4).toString("hex");
  let id = base;
  for (let n = 2; id === DEFAULT_ID || id === "ws" || registered.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

function cleanName(value) {
  const name = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!name) throw new WorkspaceError("Give the workspace a name.");
  if (name.length > MAX_NAME) throw new WorkspaceError(`Keep the name under ${MAX_NAME} characters.`);
  return name;
}

function cleanDatabaseUrl(value) {
  const text = String(value ?? "").trim();
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new WorkspaceError("Paste the database URL, e.g. mysql://user:password@host:3306/project_b");
  }
  if (url.protocol !== "mysql:") throw new WorkspaceError("The database URL must start with mysql://");
  if (!url.pathname.replace(/^\//, "")) throw new WorkspaceError("The database URL must end with the database name, e.g. …:3306/project_b");
  return text;
}

function cleanSiteUrl(value, label) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (text.length > MAX_URL || !/^https?:\/\/[^\s/]+/i.test(text)) throw new WorkspaceError(`${label} must be an http(s) address.`);
  return text;
}

// Server and database name as MySQL itself reports them, so two URLs for the same database match.
async function identityOf(workspace) {
  if (workspace.locals.has("identity")) return workspace.locals.get("identity");
  const [[row]] = await workspace.run(() => db.getPool().query("SELECT @@hostname AS host, @@port AS port, DATABASE() AS name"));
  const identity = `${row.host}:${row.port}/${row.name}`;
  workspace.locals.set("identity", identity);
  return identity;
}

async function checkNotInUse(workspace) {
  let identity;
  try {
    identity = await identityOf(workspace);
  } catch (err) {
    throw new WorkspaceError(`Couldn't connect to that database: ${err.message}`);
  }
  const others = [defaultWorkspace, ...registered.values()].filter((other) => other.id !== workspace.id && other.connection && !other.error);
  for (const other of others) {
    const taken = await identityOf(other).catch(() => null);
    if (taken === identity) throw new WorkspaceError(`That database is already used by the workspace “${other.name}”.`, 409);
  }
}

// The default database's tables, empty: link-gate's, the videos server's and Studio's own.
async function copySchema(target) {
  const statements = await defaultWorkspace.run(async () => {
    const pool = db.getPool();
    const [tables] = await pool.query(
      "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME"
    );
    const created = [];
    for (const { name } of tables) {
      if (name === REGISTRY_TABLE) continue;
      const [[row]] = await pool.query("SHOW CREATE TABLE ??", [name]);
      created.push(row["Create Table"].replace(/^CREATE TABLE/, "CREATE TABLE IF NOT EXISTS").replace(/ AUTO_INCREMENT=\d+/, ""));
    }
    return created;
  });

  await target.run(async () => {
    const connection = await db.getPool().getConnection();
    try {
      // Tables are created alphabetically, so a foreign key may name one that comes later.
      await connection.query("SET FOREIGN_KEY_CHECKS = 0");
      for (const sql of statements) await connection.query(sql);
      await connection.query("SET FOREIGN_KEY_CHECKS = 1");
    } finally {
      connection.release();
    }
  });
}

async function prepare(workspace) {
  await checkNotInUse(workspace);
  await copySchema(workspace);
  await workspace.run(async () => {
    await store.init();
    await variables.init();
    await ensureReelWorkflows(store);
    await ensureTeraboxWorkflow(store);
  });
  workspace.locals.set("ready", Promise.resolve());
}

async function close(workspace) {
  const pool = workspace.locals.get("pool");
  workspace.locals.clear();
  await pool?.end().catch(() => {});
}

function secretColumns(id, { databaseUrl, accountPepper }) {
  const key = masterKey();
  return {
    database_url: encrypt(secretName(id, "database_url"), databaseUrl, key),
    account_pepper: accountPepper ? encrypt(secretName(id, "account_pepper"), accountPepper, key) : null,
  };
}

async function create(input = {}) {
  const problem = setupProblem();
  if (problem) throw new WorkspaceError(problem, 409);
  const name = cleanName(input.name);
  const fields = {
    id: uniqueId(name),
    name,
    databaseUrl: cleanDatabaseUrl(input.databaseUrl),
    siteUrl: cleanSiteUrl(input.siteUrl, "Videos site"),
    blogsiteUrl: cleanSiteUrl(input.blogsiteUrl, "Blogsite"),
    accountPepper: String(input.accountPepper ?? "").trim(),
  };
  const workspace = build(fields);
  try {
    await prepare(workspace);
    const secrets = secretColumns(fields.id, fields);
    await mainPool().query(
      `INSERT INTO ${REGISTRY_TABLE} (id, name, database_url, site_url, blogsite_url, account_pepper) VALUES (?, ?, ?, ?, ?, ?)`,
      [fields.id, name, secrets.database_url, workspace.siteUrl, workspace.blogsiteUrl, secrets.account_pepper]
    );
  } catch (err) {
    await close(workspace);
    throw err;
  }
  registered.set(workspace.id, workspace);
  return toPublic(workspace);
}

// Blank database URL or account pepper keeps the saved one; `clearAccountPepper` removes the pepper.
async function update(id, input = {}) {
  const existing = registered.get(id);
  if (!existing) throw new WorkspaceError(id === DEFAULT_ID ? "The default workspace is set in .env." : "Workspace not found", id === DEFAULT_ID ? 409 : 404);
  const problem = setupProblem();
  if (problem) throw new WorkspaceError(problem, 409);

  const newUrl = String(input.databaseUrl ?? "").trim();
  if (!newUrl && existing.error) throw new WorkspaceError(existing.error);
  const newPepper = String(input.accountPepper ?? "").trim();
  const fields = {
    id,
    name: input.name === undefined ? existing.name : cleanName(input.name),
    databaseUrl: newUrl ? cleanDatabaseUrl(newUrl) : existing.databaseUrl,
    siteUrl: input.siteUrl === undefined ? existing.siteUrl : cleanSiteUrl(input.siteUrl, "Videos site"),
    blogsiteUrl: input.blogsiteUrl === undefined ? existing.blogsiteUrl : cleanSiteUrl(input.blogsiteUrl, "Blogsite"),
    accountPepper: input.clearAccountPepper ? "" : newPepper || existing.accountPepper,
  };

  const databaseChanged = fields.databaseUrl !== existing.databaseUrl;
  const workspace = databaseChanged ? build(fields) : existing;
  if (databaseChanged) {
    try {
      await prepare(workspace);
    } catch (err) {
      await close(workspace);
      throw err;
    }
  } else {
    Object.assign(workspace, {
      name: fields.name,
      siteUrl: context.originOf(fields.siteUrl),
      blogsiteUrl: context.pathUrlOf(fields.blogsiteUrl),
      accountPepper: fields.accountPepper,
    });
  }

  const secrets = secretColumns(id, fields);
  await mainPool().query(
    `UPDATE ${REGISTRY_TABLE} SET name = ?, database_url = ?, site_url = ?, blogsite_url = ?, account_pepper = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ?`,
    [fields.name, secrets.database_url, workspace.siteUrl, workspace.blogsiteUrl, secrets.account_pepper, id]
  );
  if (databaseChanged) {
    workspace.createdAt = existing.createdAt;
    registered.set(id, workspace);
    await close(existing);
  }
  return toPublic(workspace);
}

/** Takes the workspace off the list. Its database and media folder are left as they are. */
async function remove(id) {
  const workspace = registered.get(id);
  if (!workspace) throw new WorkspaceError(id === DEFAULT_ID ? "The default workspace can't be removed." : "Workspace not found", id === DEFAULT_ID ? 409 : 404);
  await mainPool().query(`DELETE FROM ${REGISTRY_TABLE} WHERE id = ?`, [id]);
  registered.delete(id);
  await close(workspace);
  return true;
}

module.exports = { WorkspaceError, setupProblem, init, find, ready, scope, all, list, toPublic, create, update, remove };
