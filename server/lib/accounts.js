const crypto = require("node:crypto");
const { config } = require("./config");
const { getPool } = require("./db");

const ROLES = { free: "free", pro: "pro" };

// New numbers are 64 random bits as xxxx-xxxx-xxxx-xxxx; older accounts still hold a UUID.
const ACCOUNT_NUMBER_PATTERN = /^(?:[0-9a-f]{4}(?:-[0-9a-f]{4}){3}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const isAccountNumber = (value) => typeof value === "string" && ACCOUNT_NUMBER_PATTERN.test(value);

const newAccountNumber = () => crypto.randomBytes(8).toString("hex").match(/.{4}/g).join("-");
// The non-secret id the sites know an account by (its own comments and likes, its ad-free pass); unrelated to the number.
const newPublicId = () => crypto.randomBytes(32).toString("hex");

/** The key accounts, sessions and checkouts are stored under. Every account has one, even when its number isn't stored. */
const keyFor = (accountNumber) => crypto.createHmac("sha256", config.accountPepper).update(accountNumber.toLowerCase()).digest("hex");

/** Whether `accountNumber` is this account's number, compared in constant time. */
function matchesNumber(account, accountNumber) {
  if (!isAccountNumber(String(accountNumber || "").trim())) return false;
  return crypto.timingSafeEqual(Buffer.from(keyFor(String(accountNumber).trim()), "hex"), Buffer.from(account.key, "hex"));
}

// Keys made with another pepper would match no login, so a server with the wrong one must not run against this database.
async function start() {
  const check = crypto.createHmac("sha256", config.accountPepper).update("account pepper check").digest("hex");
  await getPool().query("INSERT INTO server_settings (name, value) VALUES ('account_pepper_check', ?) ON CONFLICT DO NOTHING", [check]);
  const { rows } = await getPool().query("SELECT value FROM server_settings WHERE name = 'account_pepper_check'");
  if (rows[0].value !== check) {
    throw new Error("ACCOUNT_PEPPER doesn't match the one this database's accounts are keyed with. Set the original value.");
  }
}

async function create({ fullName }) {
  const accountNumber = newAccountNumber();
  const key = keyFor(accountNumber);
  const publicId = newPublicId();
  await getPool().query("INSERT INTO accounts (account_key, account_number, full_name, role, public_id) VALUES (?, ?, ?, ?, ?)", [
    key,
    accountNumber,
    fullName,
    ROLES.free,
    publicId,
  ]);
  return { account: { key, fullName, role: ROLES.free, proUntil: null, publicId }, accountNumber };
}

const expired = (row) => row.role === ROLES.pro && row.pro_until && new Date(row.pro_until).getTime() <= Date.now();

const SELECT_ACCOUNT = "SELECT account_key, full_name, role, pro_until, public_id FROM accounts";

// A bought Pro pass ends at pro_until and falls back to Free. Pro with no pro_until (lifetime,
// or set by an admin) never ends.
async function fromRow(row) {
  const account = {
    key: row.account_key,
    fullName: row.full_name,
    role: row.role,
    proUntil: row.pro_until || null,
    publicId: row.public_id,
  };
  if (expired(row)) {
    await getPool().query(
      "UPDATE accounts SET role = ?, pro_until = NULL WHERE account_key = ? AND role = ? AND pro_until <= NOW()",
      [ROLES.free, row.account_key, ROLES.pro]
    );
    return { ...account, role: ROLES.free, proUntil: null };
  }
  return account;
}

async function findByKey(key) {
  if (typeof key !== "string" || !/^[0-9a-f]{64}$/.test(key)) return null;
  const { rows } = await getPool().query(`${SELECT_ACCOUNT} WHERE account_key = ?`, [key]);
  return rows.length ? fromRow(rows[0]) : null;
}

/** Stores the number of an account from before numbers were kept. `accountNumber` must already be known to be its number. */
async function rememberNumber(account, accountNumber) {
  await getPool().query("UPDATE accounts SET account_number = ? WHERE account_key = ? AND account_number IS DISTINCT FROM ?", [
    accountNumber.trim().toLowerCase(),
    account.key,
    accountNumber.trim().toLowerCase(),
  ]);
}

/** The account a login number belongs to, or null. */
async function findByNumber(accountNumber) {
  const account = isAccountNumber(accountNumber) ? await findByKey(keyFor(accountNumber)) : null;
  if (account) await rememberNumber(account, accountNumber);
  return account;
}

/** The account's number, or null when it isn't stored yet. */
async function numberOf(account) {
  const { rows } = await getPool().query("SELECT account_number FROM accounts WHERE account_key = ?", [account.key]);
  const accountNumber = rows[0]?.account_number || null;
  // An app version that doesn't know the column can change the key alone, leaving a number that no longer logs in.
  return matchesNumber(account, accountNumber) ? accountNumber : null;
}

/** Replaces a leaked account number: the old one stops logging in. The caller ends the other devices' sessions. */
async function changeNumber(key) {
  const accountNumber = newAccountNumber();
  const replacement = keyFor(accountNumber);
  const changed = await getPool().transaction(async (tx) => {
    const { rowCount } = await tx.query("UPDATE accounts SET account_key = ?, account_number = ? WHERE account_key = ?", [replacement, accountNumber, key]);
    if (!rowCount) return false;
    // Checkouts still waiting on Dodo must grant Pro to the account under its new key, and its sessions follow it.
    await tx.query("UPDATE pro_checkouts SET account_key = ? WHERE account_key = ?", [replacement, key]);
    await tx.query("UPDATE account_sessions SET account_key = ? WHERE account_key = ?", [replacement, key]);
    return true;
  });
  if (!changed) return null;
  return { account: await findByKey(replacement), accountNumber };
}

/**
 * Makes the account Pro for `days` more days (added to any time it still has), or for good when `days` is null.
 * Pro that never ends is left alone. Runs inside the caller's transaction.
 */
async function grantPro(tx, key, days) {
  const { rows } = await tx.query("SELECT role, pro_until FROM accounts WHERE account_key = ? FOR UPDATE", [key]);
  if (!rows.length) return false;
  const [row] = rows;
  if (row.role === ROLES.pro && !row.pro_until) return true;

  let proUntil = null;
  if (days !== null) {
    const stillPro = row.role === ROLES.pro && !expired(row);
    const from = stillPro ? new Date(row.pro_until).getTime() : Date.now();
    proUntil = new Date(from + days * 24 * 60 * 60 * 1000);
  }
  await tx.query("UPDATE accounts SET role = ?, pro_until = ? WHERE account_key = ?", [ROLES.pro, proUntil, key]);
  return true;
}

module.exports = {
  ROLES,
  isAccountNumber,
  keyFor,
  newPublicId,
  matchesNumber,
  start,
  create,
  findByKey,
  findByNumber,
  rememberNumber,
  numberOf,
  changeNumber,
  grantPro,
};
