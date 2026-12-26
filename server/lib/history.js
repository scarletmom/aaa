const { getPool } = require("./db");

const KINDS = new Set(["video", "terabox"]);
const KEY_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
// Only this many of an account's newest watches are read back, for the history page and recommendations.
const READ_LIMIT = 1000;

const isValid = (kind, key) => KINDS.has(kind) && KEY_PATTERN.test(String(key));

/** `accountId` is the account's public id, so history survives a new account number. */
async function record(accountId, kind, key) {
  if (!accountId || !isValid(kind, key)) return;
  await getPool().query(
    `INSERT INTO watch_history (account_id, kind, item_key) VALUES (?, ?, ?)
     ON CONFLICT (account_id, kind, item_key) DO UPDATE SET watch_count = watch_history.watch_count + 1, last_at = NOW()`,
    [accountId, kind, key]
  );
}

/** The account's watches, newest first: `{ kind, key, count, watchedAt }`. */
async function recent(accountId, limit = READ_LIMIT) {
  if (!accountId) return [];
  const { rows } = await getPool().query(
    `SELECT kind, item_key, watch_count, last_at FROM watch_history WHERE account_id = ? ORDER BY last_at DESC LIMIT ?`,
    [accountId, limit]
  );
  return rows.map((row) => ({ kind: row.kind, key: row.item_key, count: Number(row.watch_count) || 1, watchedAt: row.last_at }));
}

async function remove(accountId, kind, key) {
  if (!accountId || !isValid(kind, key)) return false;
  const result = await getPool().query("DELETE FROM watch_history WHERE account_id = ? AND kind = ? AND item_key = ?", [accountId, kind, key]);
  return result.rowCount > 0;
}

async function clear(accountId) {
  if (!accountId) return;
  await getPool().query("DELETE FROM watch_history WHERE account_id = ?", [accountId]);
}

module.exports = { record, recent, remove, clear, isValid };
