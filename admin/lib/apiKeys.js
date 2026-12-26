// API keys for /run/<workflow id>, at most one per workflow. A workflow is exposed as an API while it has one.
// Only the key's SHA-256 is stored, so a key can be shown when it's made and never again.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const db = require("./site/db");
const context = require("./context");

const PREFIX = "wf_";
const file = () => path.join(context.current().dataDir, "workflow-api-keys.json");
const hashOf = (key) => crypto.createHash("sha256").update(String(key)).digest("hex");

const readFile = () => (fs.existsSync(file()) ? JSON.parse(fs.readFileSync(file(), "utf8")) : {});

function writeFile(rows) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  const tmp = `${file()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(rows, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file());
}

const fileBackend = {
  async ids() {
    return Object.keys(readFile());
  },
  async read(id) {
    const rows = readFile();
    return Object.hasOwn(rows, id) ? rows[id] : null;
  },
  async write(id, row) {
    writeFile({ ...readFile(), [id]: row });
  },
  async delete(id) {
    const { [id]: removed, ...rest } = readFile();
    if (removed) writeFile(rest);
  },
};

const dbBackend = {
  async ids() {
    const { rows } = await db.getPool().query("SELECT workflow_id FROM workflow_api_keys");
    return rows.map((row) => row.workflow_id);
  },
  async read(id) {
    const { rows: [row] } = await db.getPool().query("SELECT key_hash, hint, created_at FROM workflow_api_keys WHERE workflow_id = ?", [id]);
    return row ? { hash: row.key_hash, hint: row.hint, createdAt: new Date(row.created_at).toISOString() } : null;
  },
  async write(id, row) {
    await db.getPool().query(
      `INSERT INTO workflow_api_keys (workflow_id, key_hash, hint, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (workflow_id) DO UPDATE SET key_hash = EXCLUDED.key_hash, hint = EXCLUDED.hint, created_at = EXCLUDED.created_at`,
      [id, row.hash, row.hint, new Date(row.createdAt)]
    );
  },
  async delete(id) {
    await db.getPool().query("DELETE FROM workflow_api_keys WHERE workflow_id = ?", [id]);
  },
};

const backend = () => (db.configured ? dbBackend : fileBackend);

const exposedIds = async () => new Set(await backend().ids());

async function describe(id) {
  const row = await backend().read(id);
  return row && { hint: row.hint, createdAt: row.createdAt };
}

/** Makes the workflow's key, replacing any it had. The only time the key itself is returned. */
async function issue(id) {
  const key = PREFIX + crypto.randomBytes(32).toString("base64url");
  const row = { hash: hashOf(key), hint: `${PREFIX}••••${key.slice(-4)}`, createdAt: new Date().toISOString() };
  await backend().write(id, row);
  return { key, hint: row.hint, createdAt: row.createdAt };
}

const revoke = (id) => backend().delete(id);

// Read from storage each time, so a replaced key stops working at once on every copy of the server.
async function verify(id, key) {
  if (!key) return false;
  const row = await backend().read(id);
  return Boolean(row) && crypto.timingSafeEqual(Buffer.from(hashOf(key)), Buffer.from(row.hash));
}

module.exports = { exposedIds, describe, issue, revoke, verify };
