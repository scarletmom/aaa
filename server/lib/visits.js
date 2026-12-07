const { getPool } = require("./db");
const { config } = require("./config");
const geoip = require("./geoip");

const CREATE_VISITS = `
CREATE TABLE IF NOT EXISTS visits (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at       TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  site             VARCHAR(16)     NOT NULL,
  path             VARCHAR(512)    NULL,
  referrer         VARCHAR(512)    NULL,
  visitor_id       VARCHAR(32)     NULL,
  account_id       CHAR(64)        NULL,
  ip               VARCHAR(45)     NOT NULL,
  country_code     CHAR(2)         NULL,
  country          VARCHAR(80)     NULL,
  region           VARCHAR(120)    NULL,
  city             VARCHAR(120)    NULL,
  postal           VARCHAR(20)     NULL,
  latitude         DECIMAL(8,5)    NULL,
  longitude        DECIMAL(8,5)    NULL,
  accuracy_km      SMALLINT UNSIGNED NULL,
  timezone         VARCHAR(64)     NULL,
  asn              INT UNSIGNED    NULL,
  isp              VARCHAR(255)    NULL,
  connection_type  VARCHAR(16)     NULL,
  downlink_mbps    DECIMAL(6,2)    NULL,
  rtt_ms           SMALLINT UNSIGNED NULL,
  device           VARCHAR(16)     NULL,
  os               VARCHAR(40)     NULL,
  browser          VARCHAR(40)     NULL,
  user_agent       VARCHAR(512)    NULL,
  language         VARCHAR(35)     NULL,
  screen           VARCHAR(20)     NULL,
  client_timezone  VARCHAR(64)     NULL,
  load_id          CHAR(16)        NULL,
  ad_blocked       TINYINT(1)      NULL,
  PRIMARY KEY (id),
  KEY idx_visits_created (created_at),
  KEY idx_visits_site_created (site, created_at),
  KEY idx_visits_ip (ip),
  KEY idx_visits_account (account_id, created_at),
  KEY idx_visits_visitor (visitor_id),
  KEY idx_visits_load (load_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

// One row per page load where the browser blocked ads.
const CREATE_ADBLOCK_VISITS = `
CREATE TABLE IF NOT EXISTS adblock_visits (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_at       TIMESTAMP(3)    NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  site             VARCHAR(16)     NOT NULL,
  path             VARCHAR(512)    NULL,
  visitor_id       VARCHAR(32)     NULL,
  account_id       CHAR(64)        NULL,
  ip               VARCHAR(45)     NOT NULL,
  country_code     CHAR(2)         NULL,
  country          VARCHAR(80)     NULL,
  region           VARCHAR(120)    NULL,
  city             VARCHAR(120)    NULL,
  isp              VARCHAR(255)    NULL,
  device           VARCHAR(16)     NULL,
  os               VARCHAR(40)     NULL,
  browser          VARCHAR(40)     NULL,
  brave            TINYINT(1)      NOT NULL DEFAULT 0,
  network_blocked  TINYINT(1)      NOT NULL DEFAULT 0,
  cosmetic_blocked TINYINT(1)      NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_adblock_created (created_at),
  KEY idx_adblock_site_created (site, created_at),
  KEY idx_adblock_account (account_id, created_at),
  KEY idx_adblock_visitor (visitor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

const str = (value, max) => {
  const text = typeof value === "string" ? value.trim() : "";
  return text ? text.slice(0, max) : null;
};
const num = (value, min, max) => (Number.isFinite(value) && value >= min && value <= max ? value : null);

// Order matters: Edge and Opera also say "Chrome", Chrome also says "Safari".
const BROWSERS = [
  [/Edg(?:e|A|iOS)?\/([\d]+)/, "Edge"],
  [/(?:OPR|Opera)\/([\d]+)/, "Opera"],
  [/SamsungBrowser\/([\d]+)/, "Samsung Internet"],
  [/UCBrowser\/([\d]+)/, "UC Browser"],
  [/YaBrowser\/([\d]+)/, "Yandex"],
  [/(?:Firefox|FxiOS)\/([\d]+)/, "Firefox"],
  [/(?:Chrome|CriOS)\/([\d]+)/, "Chrome"],
  [/Version\/([\d]+).*Safari\//, "Safari"],
];
const SYSTEMS = [
  [/Windows/, "Windows"],
  [/Android ([\d]+)/, "Android"],
  [/(?:iPhone|iPod) OS ([\d]+)/, "iOS"],
  [/iPad.*OS ([\d]+)/, "iPadOS"],
  [/CrOS/, "ChromeOS"],
  [/Mac OS X/, "macOS"],
  [/Linux/, "Linux"],
];

function parseUserAgent(ua) {
  const match = (list) => {
    for (const [pattern, name] of list) {
      const found = pattern.exec(ua);
      if (found) return found[1] ? `${name} ${found[1]}` : name;
    }
    return null;
  };
  let device = "desktop";
  if (/bot|crawl|spider|slurp|headless|lighthouse/i.test(ua)) device = "bot";
  else if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) device = "tablet";
  else if (/Mobi|iPhone|Android/i.test(ua)) device = "mobile";
  return { device, os: match(SYSTEMS), browser: match(BROWSERS) };
}

// Tables made before visits were linked to accounts, or to ad blocker checks, lack these.
const ADDED = [
  ["ALTER TABLE visits ADD COLUMN account_id CHAR(64) NULL AFTER visitor_id", "ER_DUP_FIELDNAME"],
  ["ALTER TABLE visits ADD KEY idx_visits_account (account_id, created_at)", "ER_DUP_KEYNAME"],
  ["ALTER TABLE visits ADD KEY idx_visits_visitor (visitor_id)", "ER_DUP_KEYNAME"],
  ["ALTER TABLE visits ADD COLUMN load_id CHAR(16) NULL", "ER_DUP_FIELDNAME"],
  ["ALTER TABLE visits ADD COLUMN ad_blocked TINYINT(1) NULL", "ER_DUP_FIELDNAME"],
  ["ALTER TABLE visits ADD KEY idx_visits_load (load_id)", "ER_DUP_KEYNAME"],
];

const LOAD_ID = /^[0-9a-f]{16}$/;

async function ensureTable() {
  await getPool().query(CREATE_VISITS);
  await getPool().query(CREATE_ADBLOCK_VISITS);
  for (const [sql, alreadyThere] of ADDED) {
    await getPool()
      .query(sql)
      .catch((err) => {
        if (err.code !== alreadyThere) throw err;
      });
  }
}

/** `accountId` is the signed-in member's public id, already checked against a live session by the caller. */
async function record({ site, ip, userAgent, body, accountId = null }) {
  const geo = geoip.lookup(ip);
  const ua = parseUserAgent(userAgent || "");
  const connection = body.connection && typeof body.connection === "object" ? body.connection : {};
  const row = {
    site,
    path: str(body.path, 512),
    referrer: str(body.referrer, 512),
    visitor_id: /^[a-z0-9]{8,32}$/i.test(body.visitorId || "") ? body.visitorId : null,
    account_id: accountId,
    ip,
    country_code: geo.countryCode,
    country: geo.country,
    region: geo.region,
    city: geo.city,
    postal: geo.postal,
    latitude: geo.latitude,
    longitude: geo.longitude,
    accuracy_km: geo.accuracyKm,
    timezone: geo.timezone,
    asn: geo.asn,
    isp: geo.isp,
    connection_type: str(connection.effectiveType, 16),
    downlink_mbps: num(connection.downlink, 0, 9999),
    rtt_ms: num(connection.rtt, 0, 65535),
    device: ua.device,
    os: ua.os,
    browser: ua.browser,
    user_agent: str(userAgent, 512),
    language: str(body.language, 35),
    screen: /^\d{2,5}x\d{2,5}$/.test(body.screen || "") ? body.screen : null,
    client_timezone: str(body.timezone, 64),
    load_id: LOAD_ID.test(body.loadId || "") ? body.loadId : null,
    ad_blocked: typeof body.adBlocked === "boolean" ? body.adBlocked : null,
  };
  await getPool().query("INSERT INTO visits SET ?", [row]);
}

const MARK_RETRY_MS = 3000;

// The check's result can arrive before the page view it belongs to is stored, so one late retry.
async function markLoad(site, loadId, blocked) {
  const mark = () =>
    getPool().query("UPDATE visits SET ad_blocked = ? WHERE load_id = ? AND site = ? AND ad_blocked IS NULL", [blocked, loadId, site]);
  const [result] = await mark();
  if (result.affectedRows === 0) {
    setTimeout(() => mark().catch((err) => console.error(`ad blocker mark failed: ${err.message}`)), MARK_RETRY_MS).unref();
  }
}

/** A page load's ad blocker check; only blocked loads get an adblock_visits row. `accountId` as for `record`. */
async function recordAdBlock({ site, ip, userAgent, body, accountId = null }) {
  // Pages from before the check reported clear loads only sent blocked ones, without `blocked`.
  const blocked = body.blocked !== false;
  if (LOAD_ID.test(body.loadId || "")) await markLoad(site, body.loadId, blocked);
  if (!blocked) return;
  const geo = geoip.lookup(ip);
  const ua = parseUserAgent(userAgent || "");
  const row = {
    site,
    path: str(body.path, 512),
    visitor_id: /^[a-z0-9]{8,32}$/i.test(body.visitorId || "") ? body.visitorId : null,
    account_id: accountId,
    ip,
    country_code: geo.countryCode,
    country: geo.country,
    region: geo.region,
    city: geo.city,
    isp: geo.isp,
    device: ua.device,
    os: ua.os,
    browser: ua.browser,
    brave: body.brave === true,
    network_blocked: body.network === true,
    cosmetic_blocked: body.cosmetic === true,
  };
  await getPool().query("INSERT INTO adblock_visits SET ?", [row]);
}

async function purge() {
  for (const table of ["visits", "adblock_visits"]) {
    await getPool().query(`DELETE FROM ${table} WHERE created_at < NOW() - INTERVAL ? DAY`, [config.visitRetentionDays]);
  }
}

async function start() {
  await ensureTable();
  const clean = () => purge().catch((err) => console.error(`visit purge failed: ${err.message}`));
  clean();
  setInterval(clean, 24 * 60 * 60 * 1000).unref();
}

module.exports = { start, record, recordAdBlock, parseUserAgent };
