const { getPool } = require("./db");
const { effectiveRole } = require("./accounts");

const PAGE_SIZE = 50;
const PUBLIC_ID = /^[0-9a-f]{64}$/;
const PLACE_LIMIT = 10;
const DEVICE_LIMIT = 6;

// A member's own visits, plus the ones from the same browsers while signed out (before signing in, say).
const MEMBER_SQL = `(account_id = ? OR (account_id IS NULL AND visitor_id IN
  (SELECT visitor_id FROM visits WHERE account_id = ? AND visitor_id IS NOT NULL)))`;

// A browser that keeps no visitor id is told apart by its IP. The two never look alike: ids have no "." or ":".
const VISITOR_KEY = "COALESCE(visitor_id, ip)";
const VISITOR_SQL = (key) => `(visitor_id = ${key} OR (visitor_id IS NULL AND ip = ${key}))`;

function toVisit(row) {
  return {
    id: Number(row.id),
    at: row.created_at,
    site: row.site,
    path: row.path,
    referrer: row.referrer,
    visitorId: row.visitor_id,
    accountId: row.account_id || null,
    ip: row.ip,
    countryCode: row.country_code,
    country: row.country,
    region: row.region,
    city: row.city,
    postal: row.postal,
    latitude: row.latitude === null ? null : Number(row.latitude),
    longitude: row.longitude === null ? null : Number(row.longitude),
    accuracyKm: row.accuracy_km,
    timezone: row.timezone,
    asn: row.asn,
    isp: row.isp,
    connectionType: row.connection_type,
    downlinkMbps: row.downlink_mbps === null ? null : Number(row.downlink_mbps),
    rttMs: row.rtt_ms,
    device: row.device,
    os: row.os,
    browser: row.browser,
    userAgent: row.user_agent,
    language: row.language,
    screen: row.screen,
    clientTimezone: row.client_timezone,
    // Null for visits from before the check was recorded, or when it never finished.
    adBlocked: row.ad_blocked === null || row.ad_blocked === undefined ? null : Boolean(row.ad_blocked),
  };
}

function filters({ q, user }) {
  const where = [];
  const args = [];
  if (PUBLIC_ID.test(user || "")) {
    where.push(MEMBER_SQL);
    args.push(user, user);
  }
  const query = String(q || "").trim().slice(0, 100);
  if (query) {
    const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
    const columns = ["ip", "city", "region", "country", "isp", "path"].map((column) => `${column} ILIKE ?`);
    where.push(`(${columns.join(" OR ")} OR account_id IN (SELECT public_id FROM accounts WHERE full_name ILIKE ?))`);
    args.push(...columns.map(() => like), like);
  }
  return { where, args };
}

async function adBlockSummary(base, visitorsWeek) {
  const sql = (extra) => ["created_at >= NOW() - INTERVAL '7 days'", ...base.where, ...extra].join(" AND ");
  const [{ rows: [totals] }, { rows: browsers }] = await Promise.all([
    getPool().query(
      `SELECT COUNT(*) AS week,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '1 day') AS today,
              COUNT(DISTINCT ${VISITOR_KEY}) AS visitors,
              COUNT(DISTINCT CASE WHEN brave THEN ${VISITOR_KEY} END) AS brave
         FROM adblock_visits WHERE ${sql([])}`,
      base.args
    ),
    getPool().query(
      `SELECT browser, COUNT(DISTINCT ${VISITOR_KEY}) AS count
         FROM adblock_visits WHERE ${sql([])}
        GROUP BY browser ORDER BY count DESC LIMIT 6`,
      base.args
    ),
  ]);
  const visitors = Number(totals.visitors) || 0;
  return {
    today: Number(totals.today) || 0,
    week: Number(totals.week) || 0,
    visitorsWeek: visitors,
    braveVisitors: Number(totals.brave) || 0,
    // Blocked page loads come from visitors already counted in visits, so this stays at or under 100%.
    share: visitorsWeek ? Math.min(1, visitors / visitorsWeek) : 0,
    browsers: browsers.map((row) => ({ browser: row.browser, count: Number(row.count) })),
  };
}

async function memberAdBlock(user) {
  const { rows: [row] } = await getPool().query(
    `SELECT COUNT(*) AS count, MAX(created_at) AS last_at FROM adblock_visits
      WHERE account_id = ? OR (account_id IS NULL AND visitor_id IN
        (SELECT visitor_id FROM visits WHERE account_id = ? AND visitor_id IS NOT NULL))`,
    [user, user]
  );
  return { count: Number(row.count) || 0, lastAt: row.last_at };
}

async function membersByIds(ids) {
  if (!ids.length) return new Map();
  const { rows } = await getPool().query("SELECT public_id, full_name, role, pro_until FROM accounts WHERE public_id = ANY(?)", [ids]);
  return new Map(rows.map((row) => [row.public_id, { id: row.public_id, name: row.full_name, role: effectiveRole(row) }]));
}

// Where and on what a member has been, over everything the visits table still holds.
async function memberSummary(user) {
  const { rows: [account] } = await getPool().query("SELECT public_id, full_name, role, pro_until, created_at FROM accounts WHERE public_id = ?", [user]);
  if (!account) return null;
  const args = [user, user];
  const { rows: [totals] } = await getPool().query(
    `SELECT COUNT(*) AS visits, COUNT(account_id) AS signed_in, MIN(created_at) AS first_at, MAX(created_at) AS last_at,
            COUNT(DISTINCT ip) AS ips, COUNT(DISTINCT visitor_id) AS browsers
       FROM visits WHERE ${MEMBER_SQL}`,
    args
  );
  const { rows: places } = await getPool().query(
    `SELECT country_code AS code, MAX(country) AS country, MAX(region) AS region, city, COUNT(*) AS count, MAX(created_at) AS last_at
       FROM visits WHERE ${MEMBER_SQL} GROUP BY country_code, city ORDER BY last_at DESC LIMIT ${PLACE_LIMIT}`,
    args
  );
  const { rows: devices } = await getPool().query(
    `SELECT device, os, browser, COUNT(*) AS count, MAX(created_at) AS last_at
       FROM visits WHERE ${MEMBER_SQL} GROUP BY device, os, browser ORDER BY last_at DESC LIMIT ${DEVICE_LIMIT}`,
    args
  );
  return {
    id: account.public_id,
    name: account.full_name,
    role: effectiveRole(account),
    joinedAt: account.created_at,
    visits: Number(totals.visits) || 0,
    signedIn: Number(totals.signed_in) || 0,
    firstAt: totals.first_at,
    lastAt: totals.last_at,
    ips: Number(totals.ips) || 0,
    browsers: Number(totals.browsers) || 0,
    places: places.map((row) => ({ code: row.code, country: row.country, region: row.region, city: row.city, count: Number(row.count), lastAt: row.last_at })),
    devices: devices.map((row) => ({ device: row.device, os: row.os, browser: row.browser, count: Number(row.count), lastAt: row.last_at })),
    adBlock: await memberAdBlock(user),
  };
}

async function summary(base) {
  const sql = (extra) => ["created_at >= NOW() - INTERVAL '7 days'", ...base.where, ...extra].join(" AND ");
  const { rows: [totals] } = await getPool().query(
    `SELECT COUNT(*) AS week,
            COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '1 day') AS today,
            COUNT(DISTINCT ${VISITOR_KEY}) AS visitors
       FROM visits WHERE ${sql([])}`,
    base.args
  );
  const { rows: countries } = await getPool().query(
    `SELECT country_code AS code, MAX(country) AS name, COUNT(*) AS count
       FROM visits WHERE ${sql(["country_code IS NOT NULL"])}
      GROUP BY country_code ORDER BY count DESC LIMIT 6`,
    base.args
  );
  const visitorsWeek = Number(totals.visitors) || 0;
  return {
    today: Number(totals.today) || 0,
    week: Number(totals.week) || 0,
    visitorsWeek,
    countries: countries.map((row) => ({ code: row.code, name: row.name, count: Number(row.count) })),
    adBlock: await adBlockSummary(base, visitorsWeek),
  };
}

const AD_FILTERS = { blocked: "ad_blocked", clear: "NOT ad_blocked" };

const cursorId = (before) => {
  const id = Number(before);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

async function withMembers(rows) {
  const visits = rows.map(toVisit);
  const members = await membersByIds([...new Set(visits.map((v) => v.accountId).filter(Boolean))]);
  return visits.map((visit) => ({ ...visit, member: members.get(visit.accountId) || null }));
}

// One row per visitor: their latest matching visit, with how many page views they have in all.
async function list({ q, user, ads, before }) {
  const base = filters({ q, user });
  // Only the list: the summary keeps counting every visit, so the ad blocker share stays meaningful.
  const where = [...base.where, ...(AD_FILTERS[ads] ? [AD_FILTERS[ads]] : [])];
  const cursor = cursorId(before);
  const { rows } = await getPool().query(
    `SELECT v.*, latest.visitor,
            (SELECT COUNT(*) FROM visits WHERE ${VISITOR_SQL("latest.visitor")}) AS views
       FROM (SELECT ${VISITOR_KEY} AS visitor, MAX(id) AS id
               FROM visits ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
              GROUP BY 1 ${cursor ? "HAVING MAX(id) < ?" : ""}
              ORDER BY 2 DESC LIMIT ${PAGE_SIZE + 1}) latest
       JOIN visits v ON v.id = latest.id
      ORDER BY v.id DESC`,
    cursor ? [...base.args, cursor] : base.args
  );
  const page = rows.slice(0, PAGE_SIZE);
  const visits = await withMembers(page);
  return {
    visitors: visits.map((visit, i) => ({ ...visit, visitor: page[i].visitor, views: page[i].views })),
    next: rows.length > PAGE_SIZE ? visits.at(-1).id : null,
    ...(before ? {} : { summary: await summary(base), ...(PUBLIC_ID.test(user || "") ? { member: await memberSummary(user) } : {}) }),
  };
}

/** Everything one visitor opened, newest first. `visitor` is the key `list` gives each row. */
async function history(visitor, { before }) {
  const cursor = cursorId(before);
  const { rows } = await getPool().query(
    `SELECT * FROM visits WHERE ${VISITOR_SQL("?")} ${cursor ? "AND id < ?" : ""} ORDER BY id DESC LIMIT ${PAGE_SIZE + 1}`,
    [visitor, visitor, ...(cursor ? [cursor] : [])]
  );
  const visits = await withMembers(rows.slice(0, PAGE_SIZE));
  return { visits, next: rows.length > PAGE_SIZE ? visits.at(-1).id : null };
}

module.exports = { list, history };
