const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const { config } = require("./config");

const AUDIENCE = { play: "news-play", account: "videos-account", search: "search-pass", watch: "watch-pass", result: "search-result" };

function sign(audience, payload, ttlSeconds) {
  return jwt.sign(payload, config.jwtSecret, { algorithm: "HS256", audience, expiresIn: ttlSeconds });
}

function verify(audience, token) {
  if (typeof token !== "string" || !token) return null;
  try {
    return jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"], audience });
  } catch {
    return null;
  }
}

// `preview` marks a free version played in place of a Pro video, which ends on an upgrade card instead of Up next.
const signPlay = (tag, { preview = false } = {}) => sign(AUDIENCE.play, preview ? { sub: tag, preview: true } : { sub: tag }, config.playTtlSeconds);
const verifyPlay = (token) => verify(AUDIENCE.play, token);
const signResultPlay = (searchId, resultId) => sign(AUDIENCE.result, { sub: searchId, result: resultId }, config.playTtlSeconds);
const verifyResultPlay = (token) => verify(AUDIENCE.result, token);
// Tokens from before sessions carried the account number in `sub`. /api/account still trades one for a session.
const LEGACY_ACCOUNT_SUB = /^(?:[0-9a-f]{4}(?:-[0-9a-f]{4}){3}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

// Only the session id: nothing in a token read off the page identifies the account or helps log in.
const signAccount = (sessionId) => sign(AUDIENCE.account, { sid: sessionId }, config.accountTtlSeconds);

/** `{ sessionId }` from a valid account token, `{ accountNumber }` from a valid pre-session one, otherwise null. */
function verifyAccount(token) {
  const claims = verify(AUDIENCE.account, token);
  if (typeof claims?.sid === "string") return { sessionId: claims.sid };
  if (typeof claims?.sub === "string" && LEGACY_ACCOUNT_SUB.test(claims.sub)) return { accountNumber: claims.sub };
  return null;
}

// Given for one solved captcha and good for one sign-in, so it can't be passed around. cf/src/lib/auth.js checks it too.
const signWatchPass = (sessionId) => sign(AUDIENCE.watch, { sid: sessionId }, config.watchPassTtlSeconds);
const verifyWatchPass = (token, sessionId) => Boolean(sessionId) && verify(AUDIENCE.watch, token)?.sid === sessionId;

// Given for one solved captcha, so a visitor isn't asked again on every link. Tied to the visitor's address.
const signSearchPass = (visitor) => sign(AUDIENCE.search, { sub: visitor }, config.searchPassTtlSeconds);
const verifySearchPass = (token, visitor) => verify(AUDIENCE.search, token)?.sub === visitor;

// Telegram's startapp parameter only allows [A-Za-z0-9_-], so no JWT dots: base64url payload
// followed by a fixed-length base64url signature.
const APP_SIG_LENGTH = 22;

function appSignature(payload) {
  return crypto.createHmac("sha256", `${config.jwtSecret}:telegram-app`).update(payload).digest().subarray(0, 16).toString("base64url");
}

function signApp(tag) {
  const payload = Buffer.from(JSON.stringify({ s: tag, e: Math.floor(Date.now() / 1000) + config.appTtlSeconds })).toString("base64url");
  return payload + appSignature(payload);
}

function verifyApp(token) {
  if (typeof token !== "string" || token.length <= APP_SIG_LENGTH || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const payload = token.slice(0, -APP_SIG_LENGTH);
  const expected = Buffer.from(appSignature(payload));
  const given = Buffer.from(token.slice(-APP_SIG_LENGTH));
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const { s, e } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof s === "string" && Number(e) * 1000 > Date.now() ? { sub: s } : null;
  } catch {
    return null;
  }
}

function bearer(req) {
  return String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
}

module.exports = { signPlay, verifyPlay, signResultPlay, verifyResultPlay, signAccount, verifyAccount, signSearchPass, verifySearchPass, signWatchPass, verifyWatchPass, signApp, verifyApp, bearer };
