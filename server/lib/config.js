const os = require("node:os");
const path = require("node:path");
const { parseCaCert } = require("./pg");

const isProduction = process.env.NODE_ENV === "production";

function origin(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return `${url.protocol}//${url.host}`;
  } catch {
    return "";
  }
}

// Keeps the path so a site hosted under a folder (https://host/news/) still works; always ends in "/".
function baseUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return `${url.origin}${url.pathname.replace(/\/?$/, "/")}`;
  } catch {
    return "";
  }
}

// A Mini App direct link, e.g. https://t.me/MyBot/watch; the video token is added as ?startapp=.
function telegramAppUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? `${url.origin}${url.pathname}` : "";
  } catch {
    return "";
  }
}

const database = {
  url: process.env.DATABASE_URL || "",
  host: process.env.POSTGRES_HOST || "",
  port: Number(process.env.POSTGRES_PORT) || 5432,
  user: process.env.POSTGRES_USER || "",
  password: process.env.POSTGRES_PASSWORD || "",
  name: process.env.POSTGRES_DATABASE || "",
  caCert: parseCaCert(process.env.POSTGRES_CA_CERT),
  disableSsl: process.env.POSTGRES_SSL === "false",
};
database.configured = Boolean(database.url || (database.host && database.user && database.name));

const config = {
  isProduction,
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET || "",
  // Keys account numbers in the database. Every server on one database needs the same value, and it can never change.
  accountPepper: (process.env.ACCOUNT_PEPPER || "").trim(),
  turnstileSecret: process.env.TURNSTILE_SECRET || "",
  turnstileSitekey: process.env.TURNSTILE_SITEKEY || "",
  captchaDevBypass: !isProduction && process.env.CAPTCHA_DEV_BYPASS === "true",
  publicUrl: baseUrl(process.env.PUBLIC_URL) || `http://localhost:${Number(process.env.PORT) || 3000}/`,
  newsSite: baseUrl(process.env.NEWS_SITE_URL),
  playTtlSeconds: 3 * 60 * 60,
  appTtlSeconds: 60 * 60,
  accountTtlSeconds: 30 * 24 * 60 * 60,
  // Devices one account can be signed in on at once; signing in on another signs out the one used least recently.
  maxDevices: Number.isInteger(Number(process.env.MAX_DEVICES)) && Number(process.env.MAX_DEVICES) >= 1 ? Number(process.env.MAX_DEVICES) : 2,
  telegramAppUrl: telegramAppUrl(process.env.TELEGRAM_APP_URL),
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || "",
  geoip: {
    accountId: (process.env.MAXMIND_ACCOUNT_ID || "").trim(),
    licenseKey: (process.env.MAXMIND_LICENSE_KEY || "").trim(),
    dir: process.env.GEOIP_DIR || path.join(__dirname, "..", "data", "geoip"),
  },
  // Dodo Payments for Pro. The key's prefix picks the API host: dodo_live_ is live, anything else test.
  dodo: {
    apiKey: (process.env.DODO_API_KEY || "").trim(),
    webhookSecret: (process.env.DODO_WEBHOOK_SECRET || "").trim(),
    productId: (process.env.DODO_PRODUCT_ID || "pdt_0NsZCAbvgSv1RYt8nSDvk").trim(),
  },
  // The admin's address, and the keys of its "Reel · Download video" and "Photo Search · Find videos" workflows (Expose as API).
  studio: {
    url: baseUrl(process.env.STUDIO_URL),
    reelDownloadKey: (process.env.REEL_DOWNLOAD_API_KEY || "").trim(),
    photoSearchKey: (process.env.PHOTO_SEARCH_API_KEY || "").trim(),
  },
  // Video and photo searches a day for a guest or a Free account. Pro has no limit.
  dailySearches: 5,
  searchPassTtlSeconds: 2 * 60 * 60,
  // How often someone watching has to pass the captcha again.
  watchPassTtlSeconds: 15 * 60,
  visitRetentionDays: Number(process.env.VISIT_RETENTION_DAYS) > 0 ? Number(process.env.VISIT_RETENTION_DAYS) : 90,
  database,
};

config.allowedOrigins = [origin(config.newsSite)].filter(Boolean);
// In development a phone opens the site at this computer's address on the network instead of localhost.
if (!isProduction && config.newsSite && new URL(config.newsSite).hostname === "localhost") {
  for (const { address, family, internal } of Object.values(os.networkInterfaces()).flat()) {
    if (family === "IPv4" && !internal) config.allowedOrigins.push(origin(config.newsSite).replace("localhost", address));
  }
}

function assertReady() {
  const missing = [];
  if (!config.jwtSecret) missing.push("JWT_SECRET");
  if (!config.accountPepper) missing.push("ACCOUNT_PEPPER");
  if (!config.captchaDevBypass && !config.turnstileSecret) missing.push("TURNSTILE_SECRET");
  if (!config.turnstileSitekey) missing.push("TURNSTILE_SITEKEY");
  if (!database.configured) missing.push("DATABASE_URL (or POSTGRES_HOST + POSTGRES_USER + POSTGRES_DATABASE)");
  if (!config.newsSite) missing.push("NEWS_SITE_URL");
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  if (isProduction && config.jwtSecret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters in production");
  if (isProduction && config.accountPepper.length < 32) throw new Error("ACCOUNT_PEPPER must be at least 32 characters in production");
}

module.exports = { config, assertReady };
