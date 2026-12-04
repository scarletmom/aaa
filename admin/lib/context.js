// The workspace a piece of work belongs to. Each request runs inside one (AsyncLocalStorage), so the
// database pool, workflows, variables and media folder all follow it; outside a request it is the default.
const path = require("node:path");
const { AsyncLocalStorage } = require("node:async_hooks");

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, "..", "data"));
const DEFAULT_ID = "default";

const scope = new AsyncLocalStorage();

function originOf(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return `${url.protocol}//${url.host}`;
  } catch {
    return "";
  }
}

// Kept with its path, as the blogsite may be served from a subfolder.
const pathUrlOf = (raw) => (/^https?:\/\//i.test(String(raw || "").trim()) ? String(raw).trim().replace(/\/+$/, "") : "");

class Workspace {
  constructor({ id, name, connection, siteUrl, blogsiteUrl, accountPepper }) {
    this.id = id;
    this.name = name;
    this.connection = connection || null;
    this.siteUrl = originOf(siteUrl);
    this.blogsiteUrl = pathUrlOf(blogsiteUrl);
    this.accountPepper = String(accountPepper || "").trim();
    this.dataDir = id === DEFAULT_ID ? DATA_DIR : path.join(DATA_DIR, "workspaces", id);
    this.locals = new Map();
  }

  get isDefault() {
    return this.id === DEFAULT_ID;
  }

  // Prefix for this workspace's public paths (/hook, /resolve, /media); the default keeps the bare ones.
  get pathPrefix() {
    return this.isDefault ? "" : `/ws/${this.id}`;
  }

  /** Module state that belongs to this workspace, made on first use. */
  local(key, create) {
    if (!this.locals.has(key)) this.locals.set(key, create());
    return this.locals.get(key);
  }

  run(fn) {
    return scope.run(this, fn);
  }
}

function envConnection() {
  const { DATABASE_URL, MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE } = process.env;
  if (DATABASE_URL) return { uri: DATABASE_URL };
  if (MYSQL_HOST && MYSQL_USER && MYSQL_DATABASE)
    return { host: MYSQL_HOST, port: Number(MYSQL_PORT) || 3306, user: MYSQL_USER, password: MYSQL_PASSWORD || "", database: MYSQL_DATABASE };
  return null;
}

const defaultWorkspace = new Workspace({
  id: DEFAULT_ID,
  name: process.env.SITE_NAME || "My website",
  connection: envConnection(),
  siteUrl: process.env.SITE_URL,
  blogsiteUrl: process.env.BLOGSITE_URL,
  accountPepper: process.env.ACCOUNT_PEPPER,
});

const current = () => scope.getStore() || defaultWorkspace;

module.exports = { DATA_DIR, DEFAULT_ID, Workspace, defaultWorkspace, current, originOf, pathUrlOf };
