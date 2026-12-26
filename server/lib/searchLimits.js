const crypto = require("node:crypto");
const { config } = require("./config");
const { getPool } = require("./db");
const { ROLES } = require("./accounts");

const KEEP_DAYS = 2;
const TODAY = "(NOW() AT TIME ZONE 'UTC')::date";

class DailyLimitError extends Error {
  constructor(usage) {
    super(`You've used your ${usage.limit} free searches for today.`);
    this.usage = usage;
  }
}

/** The address a guest is counted by. An IPv6 visitor can pick any address in their /64, so the whole /64 is one. */
function networkOf(ip) {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(8 - left.length - right.length, 0)).fill("0"), ...right];
  return groups.slice(0, 4).map((group) => parseInt(group || "0", 16).toString(16)).join(":");
}

/** A visitor's address, unreadable without JWT_SECRET. */
const visitorKey = (ip) => crypto.createHmac("sha256", `${config.jwtSecret}:visitor`).update(networkOf(String(ip || ""))).digest("base64url");

const searcherOf = (account, ip) => (account ? `account:${account.publicId}` : `guest:${visitorKey(ip)}`);
const isUnlimited = (account) => account?.role === ROLES.pro;
const itemKey = (kind, value) => `${kind}:${crypto.createHash("sha256").update(value).digest("base64url")}`;

function nextReset() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}

const usageFor = (used) => ({
  unlimited: false,
  limit: config.dailySearches,
  used,
  remaining: Math.max(config.dailySearches - used, 0),
  resetsAt: nextReset(),
});
const UNLIMITED = { unlimited: true, limit: null, used: 0, remaining: null, resetsAt: null };

async function countOf(db, searcher) {
  const { rows } = await db.query(`SELECT COUNT(*) AS used FROM daily_searches WHERE searcher = ? AND day = ${TODAY}`, [searcher]);
  return rows[0].used;
}

async function usage(account, ip) {
  return isUnlimited(account) ? UNLIMITED : usageFor(await countOf(getPool(), searcherOf(account, ip)));
}

/**
 * Counts one search for today, or throws DailyLimitError. The same item again on the same day is free.
 * Resolves to `{ usage, undo }`; call `undo` when the search failed through no fault of the visitor.
 */
async function spend(account, ip, item) {
  if (isUnlimited(account)) return { usage: UNLIMITED, undo: async () => UNLIMITED };
  const searcher = searcherOf(account, ip);
  return getPool().transaction(async (tx) => {
    // Searches sent at the same moment wait for each other here, so they can't all fit under the limit.
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [searcher]);
    const used = await countOf(tx, searcher);
    const { rows } = await tx.query(`SELECT 1 FROM daily_searches WHERE searcher = ? AND day = ${TODAY} AND item = ?`, [searcher, item]);
    if (rows.length) return { usage: usageFor(used), undo: async () => usageFor(used) };
    if (used >= config.dailySearches) throw new DailyLimitError(usageFor(used));
    const { rows: [{ day }] } = await tx.query(
      `INSERT INTO daily_searches (searcher, day, item) VALUES (?, ${TODAY}, ?) RETURNING day::text AS day`,
      [searcher, item]
    );
    const undo = async () => {
      await getPool().query("DELETE FROM daily_searches WHERE searcher = ? AND day = ?::date AND item = ?", [searcher, day, item]);
      return usage(account, ip);
    };
    return { usage: usageFor(used + 1), undo };
  });
}

function start() {
  const clear = () =>
    getPool()
      .query(`DELETE FROM daily_searches WHERE day < ${TODAY} - ?::integer`, [KEEP_DAYS])
      .catch((err) => console.error(`daily searches cleanup failed: ${err.message}`));
  clear();
  setInterval(clear, 24 * 60 * 60 * 1000).unref();
}

module.exports = { DailyLimitError, visitorKey, networkOf, searcherOf, usage, spend, itemKey, start };
