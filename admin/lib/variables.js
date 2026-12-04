// Workflow variables kept in the app, encrypted with AES-256-GCM. The key comes from SECRETS_KEY,
// which stays out of the database, so a copy of the database alone can't reveal any value.
const fs = require("node:fs");
const path = require("node:path");
const db = require("./site/db");
const context = require("./context");
const { masterKey, encrypt, decrypt } = require("./secretBox");

const dataDir = () => context.current().dataDir;
const file = () => path.join(dataDir(), "variables.json");
const NAME_RULE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const MAX_VALUE_LENGTH = 16 * 1024;
// Shorter values would mask ordinary words in run history.
const MIN_REDACT_LENGTH = 6;

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS workflow_variables (
  name        VARCHAR(64)   NOT NULL,
  value       TEXT          NOT NULL,
  updated_at  TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

class VariableError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const fileBackend = {
  async load() {
    if (!fs.existsSync(file())) return [];
    const saved = JSON.parse(fs.readFileSync(file(), "utf8"));
    return Object.entries(saved).map(([name, row]) => ({ name, value: row.value, updatedAt: row.updatedAt }));
  },
  async writeAll(rows) {
    fs.mkdirSync(dataDir(), { recursive: true });
    const tmp = `${file()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries([...rows].map(([name, row]) => [name, { value: row.value, updatedAt: row.updatedAt }])), null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file());
  },
  async write(name, row, rows) {
    await this.writeAll(rows);
  },
  async delete(name, rows) {
    await this.writeAll(rows);
  },
};

const dbBackend = {
  async load() {
    await db.getPool().query(CREATE_TABLE);
    const [rows] = await db.getPool().query("SELECT name, value, updated_at FROM workflow_variables");
    return rows.map((row) => ({ name: row.name, value: row.value, updatedAt: new Date(row.updated_at).toISOString() }));
  },
  async write(name, row) {
    await db.getPool().query(
      "INSERT INTO workflow_variables (name, value, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)",
      [name, row.value, new Date(row.updatedAt)]
    );
  },
  async delete(name) {
    await db.getPool().query("DELETE FROM workflow_variables WHERE name = ?", [name]);
  },
};

const backend = () => (db.configured ? dbBackend : fileBackend);

// rows: name -> { value: encrypted blob, updatedAt }; plain: name -> decrypted value for the ones the key opens.
const state = () => context.current().local("variables", () => ({ rows: new Map(), plain: new Map() }));

function decryptAll() {
  const { rows } = state();
  const key = masterKey();
  const next = new Map();
  if (key) {
    for (const [name, row] of rows) {
      try {
        next.set(name, decrypt(name, row.value, key));
      } catch {
        console.error(`Variable ${name} can't be decrypted with the current SECRETS_KEY`);
      }
    }
  }
  state().plain = next;
}

async function init() {
  const loaded = await backend().load();
  const { rows } = state();
  rows.clear();
  for (const row of loaded) rows.set(row.name, { value: row.value, updatedAt: row.updatedAt });
  decryptAll();
}

function checkName(name) {
  if (!NAME_RULE.test(String(name || ""))) throw new VariableError("Use letters, digits and _ only, starting with a letter or _, up to 64 characters.");
}

async function set(name, value) {
  checkName(name);
  const key = masterKey();
  if (!key) throw new VariableError("Set SECRETS_KEY in the server's environment before adding variables.", 409);
  const text = String(value ?? "");
  if (!text) throw new VariableError("Value can't be empty.");
  if (text.length > MAX_VALUE_LENGTH) throw new VariableError("Value is over 16 KB.");
  const row = { value: encrypt(name, text, key), updatedAt: new Date().toISOString() };
  const { rows, plain } = state();
  rows.set(name, row);
  await backend().write(name, row, rows);
  plain.set(name, text);
}

async function remove(name) {
  const { rows, plain } = state();
  if (!rows.has(name)) return false;
  rows.delete(name);
  plain.delete(name);
  await backend().delete(name, rows);
  return true;
}

// Only the last 4 characters, and only for values long enough that this gives nothing useful away.
function hint(value) {
  if (value == null) return null;
  return value.length >= 12 ? `••••${value.slice(-4)}` : "••••••";
}

function list() {
  const { rows, plain } = state();
  return [...rows.entries()]
    .map(([name, row]) => ({ name, hint: hint(plain.get(name)), readable: plain.has(name), updatedAt: row.updatedAt }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const values = () => Object.fromEntries(state().plain);
const configured = () => Boolean(masterKey());

function redactText(text) {
  const { plain } = state();
  let out = String(text);
  for (const [name, value] of plain) {
    if (value.length >= MIN_REDACT_LENGTH && out.includes(value)) out = out.split(value).join(`[${name}]`);
  }
  return out;
}

// Copies the value with every variable's text replaced by its name, for run history and error messages.
function redact(value) {
  if (!state().plain.size) return value;
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)]));
  return value;
}

module.exports = { VariableError, NAME_RULE, init, set, remove, list, values, configured, redact, redactText };
