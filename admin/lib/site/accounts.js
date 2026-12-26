// The blogsite's accounts. The server owns the `accounts` table; Studio reads it, changes
// role and pro_until (the same two columns the server's Pro checkout writes), and can issue a new login number the way
// the server's /api/account/new-number does.
const crypto = require("node:crypto");
const { getPool, transaction } = require("./db");
const context = require("../context");

const ROLES = ["free", "pro"];
const PAGE_SIZE = 50;
const ACCOUNT_NUMBER_PATTERN = /^(?:[0-9a-f]{4}(?:-[0-9a-f]{4}){3}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const KEY_PATTERN = /^[0-9a-f]{64}$/;

class AccountError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// Only with the server's ACCOUNT_PEPPER can a login number be turned into the key that logs it in.
const pepper = () => context.current().accountPepper;
const keyFor = (accountNumber) => crypto.createHmac("sha256", pepper()).update(accountNumber.toLowerCase()).digest("hex");

// A bought Pro pass that has ended counts as Free; the server rewrites the row the next time the member signs in.
const PRO_LIVE = "(a.pro_until IS NULL OR a.pro_until > NOW())";
const ROLE_SQL = {
  free: `(a.role <> 'pro' OR NOT ${PRO_LIVE})`,
  pro: `(a.role = 'pro' AND ${PRO_LIVE})`,
};

const effectiveRole = (row) => (row.role === "pro" && !(row.pro_until && new Date(row.pro_until).getTime() <= Date.now()) ? "pro" : "free");

function toAccount(row) {
  const role = effectiveRole(row);
  return {
    key: row.account_key,
    name: row.full_name,
    role,
    proUntil: role === "pro" && row.pro_until ? new Date(row.pro_until).toISOString() : null,
    proEnded: row.role === "pro" && role !== "pro" ? new Date(row.pro_until).toISOString() : null,
    publicId: row.public_id,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at || null,
    devices: Number(row.devices) || 0,
    paidCheckouts: Number(row.paid_checkouts) || 0,
    lastPlace: row.last_visit_at ? { city: row.last_city, country: row.last_country, code: row.last_country_code, at: row.last_visit_at } : null,
  };
}

function filters({ q, role }) {
  const where = [];
  const args = [];
  if (ROLE_SQL[role]) where.push(ROLE_SQL[role]);
  const query = String(q || "").trim().slice(0, 120);
  if (query) {
    const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
    const exact = [];
    if (ACCOUNT_NUMBER_PATTERN.test(query) && pepper()) exact.push(keyFor(query));
    if (KEY_PATTERN.test(query)) exact.push(query.toLowerCase());
    where.push(`(a.full_name ILIKE ? OR a.account_number = ?${exact.length ? " OR a.account_key = ANY(?) OR a.public_id = ANY(?)" : ""})`);
    args.push(like, query.toLowerCase(), ...(exact.length ? [exact, exact] : []));
  }
  return { where, args };
}

const whereSql = (where) => (where.length ? `WHERE ${where.join(" AND ")}` : "");

// A device counts as signed in for 30 days after it was last seen, the server's account token lifetime. The latest
// signed-in visit is found through the (account_id, created_at) index.
async function selectAccounts(where, args, tail) {
  const { rows } = await getPool().query(
    `SELECT a.account_key, a.full_name, a.role, a.pro_until, a.public_id, a.created_at, s.last_seen_at, s.devices, c.paid_checkouts,
            v.city AS last_city, v.country AS last_country, v.country_code AS last_country_code, v.created_at AS last_visit_at
       FROM accounts a
       LEFT JOIN (SELECT account_key, MAX(last_seen_at) AS last_seen_at,
           COUNT(*) FILTER (WHERE ended_reason IS NULL AND last_seen_at > NOW() - INTERVAL '30 days') AS devices
         FROM account_sessions GROUP BY account_key) s ON s.account_key = a.account_key
       LEFT JOIN (SELECT account_key, COUNT(*) AS paid_checkouts FROM pro_checkouts WHERE status = 'paid' GROUP BY account_key) c
         ON c.account_key = a.account_key
       LEFT JOIN visits v ON v.id = (SELECT MAX(id) FROM visits WHERE account_id = a.public_id)
       ${whereSql(where)} ${tail}`,
    args
  );
  return rows;
}

async function counts() {
  const { rows: [row] } = await getPool().query(
    `SELECT COUNT(*) AS total, ${ROLES.map((role) => `COUNT(*) FILTER (WHERE ${ROLE_SQL[role]}) AS "${role}"`).join(", ")},
            COUNT(*) FILTER (WHERE a.created_at >= NOW() - INTERVAL '7 days') AS week
       FROM accounts a`
  );
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value) || 0]));
}

async function list({ q, role, offset }) {
  const { where, args } = filters({ q, role });
  const start = Math.max(Number.parseInt(offset, 10) || 0, 0);
  const rows = await selectAccounts(where, args, `ORDER BY a.created_at DESC, a.account_key LIMIT ${PAGE_SIZE + 1} OFFSET ${start}`);
  return {
    accounts: rows.slice(0, PAGE_SIZE).map(toAccount),
    next: rows.length > PAGE_SIZE ? start + PAGE_SIZE : null,
    ...(start ? {} : { counts: await counts() }),
    numberSearch: Boolean(pepper()),
  };
}

async function get(key) {
  if (!KEY_PATTERN.test(String(key))) return null;
  const rows = await selectAccounts(["a.account_key = ?"], [key], "");
  return rows[0] ? toAccount(rows[0]) : null;
}

/** The number the member logs in with, or null when it isn't stored yet. */
async function loginNumber(key) {
  if (!KEY_PATTERN.test(String(key))) throw new AccountError("Member not found", 404);
  const { rows: [row] } = await getPool().query("SELECT account_number FROM accounts WHERE account_key = ?", [key]);
  if (!row) throw new AccountError("Member not found", 404);
  // An app version that doesn't know the column can change the key alone, leaving a number that no longer logs in.
  const stale = row.account_number && pepper() && keyFor(row.account_number) !== key;
  return stale ? null : row.account_number;
}

function planInput(body) {
  const role = body?.role;
  if (!ROLES.includes(role)) throw new AccountError("role must be free or pro");
  if (role !== "pro" || body.proUntil === null || body.proUntil === undefined || body.proUntil === "") return { role, proUntil: null };
  const proUntil = new Date(body.proUntil);
  if (Number.isNaN(proUntil.getTime())) throw new AccountError("proUntil must be a date");
  if (proUntil.getTime() <= Date.now()) throw new AccountError("The Pro end date must be in the future");
  return { role, proUntil };
}

/** Sets the plan; the member's next page load picks it up, as it does after a Pro purchase. */
async function setPlan(key, body) {
  const { role, proUntil } = planInput(body);
  if (!KEY_PATTERN.test(String(key))) throw new AccountError("Member not found", 404);
  const result = await getPool().query("UPDATE accounts SET role = ?, pro_until = ? WHERE account_key = ?", [role, proUntil, key]);
  if (!result.rowCount) throw new AccountError("Member not found", 404);
  return get(key);
}

// The server's format and its reason for ending sessions, so the blogsite asks the member to sign in again.
const newAccountNumber = () => crypto.randomBytes(8).toString("hex").match(/.{4}/g).join("-");
const SIGNED_OUT = "signed_out";

// A number keyed with a pepper other than the server's would never log in, so the server's check must match first.
async function requireServerPepper() {
  if (!pepper()) throw new AccountError("Add the server's ACCOUNT_PEPPER to this workspace to issue login numbers.", 409);
  const { rows } = await getPool().query("SELECT value FROM server_settings WHERE name = 'account_pepper_check'");
  if (!rows.length) throw new AccountError("The server hasn't started against this database yet.", 409);
  const check = crypto.createHmac("sha256", pepper()).update("account pepper check").digest("hex");
  if (rows[0].value !== check) throw new AccountError("This workspace's ACCOUNT_PEPPER isn't the server's, so a new number wouldn't log in.", 409);
}

/**
 * For a member who lost their number: a new one replaces it (the old one stops logging in) and every device is signed
 * out. Name, plan, Pro time, payments and visits stay, as the public id doesn't change.
 */
async function newLoginNumber(key) {
  if (!KEY_PATTERN.test(String(key))) throw new AccountError("Member not found", 404);
  await requireServerPepper();
  const accountNumber = newAccountNumber();
  const replacement = keyFor(accountNumber);
  await transaction(async (tx) => {
    const { rowCount } = await tx.query("UPDATE accounts SET account_key = ?, account_number = ? WHERE account_key = ?", [replacement, accountNumber, key]);
    if (!rowCount) throw new AccountError("Member not found", 404);
    // Checkouts still waiting on payment must grant Pro to the account under its new key.
    await tx.query("UPDATE pro_checkouts SET account_key = ? WHERE account_key = ?", [replacement, key]);
    await tx.query("UPDATE account_sessions SET account_key = ?, ended_reason = COALESCE(ended_reason, ?) WHERE account_key = ?", [replacement, SIGNED_OUT, key]);
  });
  return { account: await get(replacement), accountNumber };
}

module.exports = { AccountError, effectiveRole, list, get, loginNumber, setPlan, newLoginNumber };
