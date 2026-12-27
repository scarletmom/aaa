const express = require("express");
const { config, assertReady } = require("./lib/config");
const db = require("./lib/db");
const videos = require("./lib/videos");
const feed = require("./lib/feed");
const history = require("./lib/history");
const shorts = require("./lib/shorts");
const teraboxVideos = require("./lib/teraboxVideos");
const tokens = require("./lib/tokens");
const { watchUrl } = require("./lib/news");
const { verifyCaptcha } = require("./lib/captcha");
const { playable } = require("./lib/workflows");
const telegram = require("./lib/telegram");
const terabox = require("./lib/terabox");
const geoip = require("./lib/geoip");
const visits = require("./lib/visits");
const accounts = require("./lib/accounts");
const pro = require("./lib/pro");
const adFree = require("./lib/adFree");
const sessions = require("./lib/sessions");
const finder = require("./lib/finder");
const photoSearch = require("./lib/photoSearch");
const resultPlayer = require("./lib/resultPlayer");
const searchLimits = require("./lib/searchLimits");
const blog = require("./lib/blog");
const shareLinks = require("./lib/shareLinks");

assertReady();

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// Dodo Payments signs the raw body, so this route reads it before the JSON parser below can.
app.post("/api/pro/webhook", express.raw({ type: "*/*", limit: "256kb" }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  if (!pro.verifyWebhook(req.headers, raw)) return res.sendStatus(401);
  try {
    await pro.handleWebhook(JSON.parse(raw));
    res.sendStatus(204);
  } catch (err) {
    // A 5xx makes Dodo retry the delivery later.
    console.error(`pro webhook: ${err.message}`);
    res.sendStatus(500);
  }
});

app.use(express.json({ limit: "16kb" }));

// The blogsite posts JSON and sends the account token in Authorization, so its origin needs preflight answers.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && config.allowedOrigins.includes(origin)) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Search-Pass, X-Captcha-Token, X-Watch-Pass");
    res.set("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Cache-Control", "no-store");
  next();
});

// Render sits behind Cloudflare, which puts the visitor's address in CF-Connecting-IP and
// overwrites any copy a client sends; req.ip would be a Cloudflare edge address.
const clientIp = (req) => geoip.normalizeIp(req.get("cf-connecting-ip") || req.ip);

function rateLimit({ windowMs, limit, keyOf = clientIp }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = keyOf(req);
    const entry = hits.get(key);
    if (!entry || entry.resetAt < now) {
      if (hits.size > 10000) hits.clear();
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count <= limit) return next();
    res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
    res.status(429).json({ error: "Too many attempts. Please wait a few minutes and try again." });
  };
}

const captchaLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30 });
const accountLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60 });
// Every page load renews the session here, and a mobile network can put many members behind one address.
const perSession = (req) => tokens.verifyAccount(tokens.bearer(req))?.sessionId ?? clientIp(req);
const renewLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60, keyOf: perSession });
const watchPassLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30, keyOf: perSession });
const visitLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 120 });
const adBlockLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 120 });
const teraboxLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30 });
const profileLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 200 });
const searchLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 60 });
const historyLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 200 });
const shareLimit = rateLimit({ windowMs: 10 * 60 * 1000, limit: 600 });

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

async function requireCaptcha(req, res, next) {
  const response = typeof req.body?.captcha === "string" ? req.body.captcha : "";
  if (!response) return res.status(400).json({ error: "Please solve the captcha first." });
  if (!(await verifyCaptcha(response, clientIp(req)))) return res.status(403).json({ error: "Captcha check failed. Try again." });
  next();
}

const captchaNeeded = (res) => res.status(403).json({ error: "Please complete the quick check and try again.", code: "captcha_needed" });

/** For requests whose body is a picture: a Turnstile token in a header, used up by this one request. */
async function requireCaptchaToken(req, res, next) {
  if (await verifyCaptcha(req.get("x-captcha-token"), clientIp(req))) return next();
  captchaNeeded(res);
}

/**
 * What an account token stands for: `{ claims, account, sessionId }` while its session is live. Otherwise `account` is
 * missing, and `ended` says why the session was ended, if it was.
 */
async function signedIn(token) {
  const claims = tokens.verifyAccount(token);
  if (!claims?.sessionId) return { claims };
  const session = await sessions.find(claims.sessionId);
  if (!session) return { claims };
  if (session.endedReason) return { claims, ended: session.endedReason };
  const account = await accounts.findByKey(session.accountKey);
  return account ? { claims, account, sessionId: claims.sessionId } : { claims };
}

function signedOut(res, ended) {
  if (ended === sessions.ENDED.deviceLimit) {
    const devices = config.maxDevices === 1 ? "one device" : `${config.maxDevices} devices`;
    return res.status(401).json({
      error: `You were signed out because this account signed in on another device. It can be signed in on ${devices} at once.`,
      code: "device_limit",
    });
  }
  return res.status(401).json({ error: "Please sign in again.", code: "session_expired" });
}

/**
 * Sets req.account and req.sessionId from a live account token, or answers 401. The account is read from the database
 * each time, so a plan an admin changed applies at once.
 */
async function requireSignedIn(req, res, next) {
  const { account, sessionId, ended } = await signedIn(tokens.bearer(req));
  if (!account) return signedOut(res, ended);
  req.account = account;
  req.sessionId = sessionId;
  next();
}

/** Being signed in isn't enough for the videos: this sign-in also solved a captcha in the last few minutes. */
function requireWatchPass(req, res, next) {
  if (tokens.verifyWatchPass(req.get("x-watch-pass"), req.sessionId)) return next();
  captchaNeeded(res);
}

const requireViewer = [wrap(requireSignedIn), requireWatchPass];

// Saved in the background: a failure here shouldn't stop the video from playing.
function rememberWatch(account, kind, key) {
  history
    .record(account.publicId, kind, key)
    .then(() => feed.forget(account.publicId))
    .catch((err) => console.error(`watch history failed: ${err.message}`));
}

async function loadVideo(req, res, next) {
  const video = await videos.get(req.params.tag);
  if (!video) return res.status(404).json({ error: "This video doesn't exist or has been removed." });
  req.video = video;
  next();
}

/** This server as the caller reaches it: in development a phone uses this computer's network address, not localhost. */
function publicUrl(req, path) {
  const url = new URL(path, config.publicUrl);
  if (!config.isProduction && url.hostname === "localhost") url.hostname = req.hostname;
  return url;
}

function playEndpoint(req, tag, options) {
  const endpoint = publicUrl(req, "api/play");
  endpoint.searchParams.set("token", tokens.signPlay(tag, options));
  return endpoint.href;
}

/** What the player plays, from what `playable` found. */
function playbackOf(media) {
  const source = media.resolve
    ? { resolve: media.resolve }
    : { url: media.source, ...(media.qualities?.length ? { qualities: media.qualities } : {}) };
  return {
    ...(media.embed ? { embed: media.embed } : { source }),
    ...(media.episodes?.length ? { episodes: media.episodes } : {}),
  };
}

/**
 * What this viewer may play of a video: the video itself, its free version (a viewer without Pro on a Pro video that
 * has one), or nothing. `{ tag, preview }`, or null.
 */
function playableFor(video, account) {
  if (videos.canPlay(video, account)) return { tag: video.tag, preview: false };
  return video.freeVersion ? { tag: video.freeVersion.tag, preview: true } : null;
}

// Shown on the watch page: whether the video is Pro, if this viewer is locked out, and the free version they get instead.
async function accessFor(video, account) {
  const locked = !videos.canPlay(video, account);
  const full = video.fullVersion ? await videos.get(video.fullVersion.tag) : null;
  return {
    access: {
      pro: video.pro,
      locked,
      preview: locked && video.freeVersion ? { title: video.freeVersion.title, durationSeconds: video.freeVersion.durationSeconds } : null,
    },
    // Opening a free version directly suggests the full video.
    fullVersion: full ? videos.publicVideo(full) : null,
  };
}

app.get("/healthz", (req, res) => res.json({ ok: true }));

app.get("/api/config", (req, res) => {
  res.set("Cache-Control", "public, max-age=300");
  res.json({ sitekey: config.turnstileSitekey, adFreeKey: adFree.publicKey() });
});

// Beacons from the blogsite, sent as text/plain so the browser skips the CORS preflight.
const visitBeacon = (limit, store) => [
  limit,
  express.text({ type: "text/plain", limit: "4kb" }),
  wrap(async (req, res) => {
    if (!config.allowedOrigins.includes(req.headers.origin)) return res.sendStatus(403);
    let body;
    try {
      body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    } catch {
      return res.sendStatus(400);
    }
    if (!body || typeof body !== "object") return res.sendStatus(400);
    // Only a live session's token links a visit to a member, so nobody can pin visits on someone else.
    const { account } = typeof body.account === "string" && body.account ? await signedIn(body.account) : {};
    await store({ site: "news", ip: clientIp(req), userAgent: req.get("user-agent"), body, accountId: account?.publicId || null });
    res.sendStatus(204);
  }),
];

app.post("/api/visit", ...visitBeacon(visitLimit, visits.record));
app.post("/api/visit/adblock", ...visitBeacon(adBlockLimit, visits.recordAdBlock));

// No account number here: it's the login, so it is only sent when it's made or asked for (GET /api/account/number).
const sessionFor = (account, sessionId) => ({
  token: tokens.signAccount(sessionId),
  expiresIn: config.accountTtlSeconds,
  id: account.publicId,
  name: account.fullName,
  role: account.role,
  proUntil: account.proUntil ? new Date(account.proUntil).toISOString() : null,
  // The blogsite drops ads only for a valid pass; `role` alone is just for display.
  adFree: adFree.signPass(account, sessionId),
});

app.post(
  "/api/register",
  captchaLimit,
  wrap(requireCaptcha),
  wrap(async (req, res) => {
    const fullName = typeof req.body?.fullname === "string" ? req.body.fullname.trim().replace(/\s+/g, " ") : "";
    if (!fullName) return res.status(400).json({ error: "Please enter your full name." });
    if (fullName.length > 120) return res.status(400).json({ error: "Full name must be 120 characters or fewer." });

    const { account, accountNumber } = await accounts.create({ fullName });
    res.status(201).json({ ...sessionFor(account, await sessions.open(account.key)), accountNumber });
  })
);

app.post(
  "/api/login",
  captchaLimit,
  wrap(requireCaptcha),
  wrap(async (req, res) => {
    const account = await accounts.findByNumber(String(req.body?.accountNumber || "").trim());
    if (!account) return res.status(401).json({ error: "No account has that account number." });
    res.json(sessionFor(account, await sessions.open(account.key)));
  })
);

// The blogsite calls this on load: the role is re-read from the database (an admin may have changed it)
// and a fresh token is issued, so an active visitor stays signed in.
app.get(
  "/api/account",
  renewLimit,
  wrap(async (req, res) => {
    const { claims, account, sessionId, ended } = await signedIn(tokens.bearer(req));
    if (account) {
      await sessions.touch(sessionId);
      return res.json(sessionFor(account, sessionId));
    }
    // A token from before sessions is traded for one, which counts against the device limit like any sign-in.
    const legacy = claims?.accountNumber && (await accounts.findByNumber(claims.accountNumber));
    if (legacy) return res.json(sessionFor(legacy, await sessions.open(legacy.key)));
    signedOut(res, ended);
  })
);

app.post(
  "/api/logout",
  accountLimit,
  wrap(async (req, res) => {
    const { sessionId } = await signedIn(tokens.bearer(req));
    if (sessionId) await sessions.end(sessionId);
    res.sendStatus(204);
  })
);

const HISTORY_PAGE_SIZE = 30;

// The member's watch history, newest first, with videos removed since left out.
app.get(
  "/api/account/history",
  historyLimit,
  wrap(requireSignedIn),
  wrap(async (req, res) => {
    const watches = await history.recent(req.account.publicId);
    const byTag = new Map((await videos.listEnabled()).map((video) => [video.tag, video]));
    const saved = await teraboxVideos.byKeys(watches.filter((w) => w.kind === "terabox").map((w) => w.key));
    const items = watches.flatMap(({ kind, key, count, watchedAt }) => {
      if (kind === "video" && byTag.has(key)) return [{ kind, key, count, watchedAt, video: videos.publicVideo(byTag.get(key)) }];
      if (kind === "terabox" && saved.has(key)) return [{ kind, key, count, watchedAt, terabox: saved.get(key) }];
      return [];
    });
    const pages = Math.max(Math.ceil(items.length / HISTORY_PAGE_SIZE), 1);
    const page = Math.min(Math.max(Math.floor(Number(req.query.page)) || 1, 1), pages);
    res.json({ items: items.slice((page - 1) * HISTORY_PAGE_SIZE, page * HISTORY_PAGE_SIZE), page, pages, total: items.length });
  })
);

app.post(
  "/api/account/history/remove",
  historyLimit,
  wrap(requireSignedIn),
  wrap(async (req, res) => {
    const { kind, key } = req.body ?? {};
    if (!history.isValid(kind, key)) return res.status(400).json({ error: "That isn't in your history." });
    await history.remove(req.account.publicId, kind, key);
    feed.forget(req.account.publicId);
    res.sendStatus(204);
  })
);

app.post(
  "/api/account/history/clear",
  historyLimit,
  wrap(requireSignedIn),
  wrap(async (req, res) => {
    await history.clear(req.account.publicId);
    feed.forget(req.account.publicId);
    res.sendStatus(204);
  })
);

// `accountNumber` is null for an account from before numbers were stored that hasn't signed in with its number since.
app.get(
  "/api/account/number",
  accountLimit,
  wrap(requireSignedIn),
  wrap(async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ accountNumber: await accounts.numberOf(req.account) });
  })
);

async function requireAccountNumber(req, res, next) {
  const accountNumber = req.body?.accountNumber;
  if (!accounts.matchesNumber(req.account, accountNumber)) {
    return res.status(403).json({ error: "That isn't this account's number.", code: "wrong_account_number" });
  }
  await accounts.rememberNumber(req.account, accountNumber);
  next();
}

// A member whose number was never stored and who has lost it can still get a new one while signed in.
async function requireNumberIfStored(req, res, next) {
  if (!req.body?.accountNumber && !(await accounts.numberOf(req.account))) return next();
  return requireAccountNumber(req, res, next);
}

// Signs out every other device; this one stays signed in.
app.post(
  "/api/account/sign-out-others",
  captchaLimit,
  wrap(requireSignedIn),
  wrap(requireAccountNumber),
  wrap(async (req, res) => {
    await sessions.endOthers(req.account.key, req.sessionId);
    res.json(sessionFor(req.account, req.sessionId));
  })
);

// For a leaked or lost number: the old one stops working everywhere.
app.post(
  "/api/account/new-number",
  captchaLimit,
  wrap(requireSignedIn),
  wrap(requireNumberIfStored),
  wrap(async (req, res) => {
    const changed = await accounts.changeNumber(req.account.key);
    if (!changed) return res.status(401).json({ error: "Please sign in again.", code: "session_expired" });
    await sessions.endOthers(changed.account.key, req.sessionId);
    res.json({ ...sessionFor(changed.account, req.sessionId), accountNumber: changed.accountNumber });
  })
);

app.get(
  "/api/pro/plans",
  accountLimit,
  wrap(async (req, res) => {
    res.set("Cache-Control", "private, max-age=60");
    res.json({ plans: await pro.listPlans() });
  })
);

// Pro checkout: Dodo's form, shown inside the blogsite. A payment that has to leave the page (a bank's check, or a browser
// that can't show the form) returns to the blogsite's videos page.
app.post(
  "/api/pro/checkout",
  captchaLimit,
  wrap(requireSignedIn),
  wrap(async (req, res) => {
    const { account } = req;
    try {
      res.json(await pro.createCheckout(account, String(req.body?.plan || "")));
    } catch (err) {
      if (err instanceof pro.ProError) return res.status(err.status).json({ error: err.message, code: err.code });
      console.error(`pro checkout: ${err.message}`);
      res.status(502).json({ error: "The payment page couldn't be opened. Please try again in a moment." });
    }
  })
);

// Called by the blogsite once Dodo's form is done or sends the buyer back; Dodo's API decides, not the browser.
app.post(
  "/api/pro/confirm",
  accountLimit,
  wrap(requireSignedIn),
  wrap(async (req, res) => {
    const { account } = req;
    try {
      res.json({ status: await pro.confirm(account, req.body?.ref || "") });
    } catch (err) {
      if (err instanceof pro.ProError) return res.status(err.status).json({ error: err.message, code: err.code });
      console.error(`pro confirm: ${err.message}`);
      res.status(502).json({ error: "Couldn't check the payment right now. Please try again in a moment." });
    }
  })
);

app.get(
  "/api/account/payments",
  profileLimit,
  wrap(requireSignedIn),
  wrap(async (req, res) => {
    res.json({ payments: await pro.payments(req.account) });
  })
);

// ---- Video Search and Photo Search: open to guests, behind a captcha pass and a daily limit ----

/** Sets req.account for a signed-in visitor and leaves it undefined for a guest. A token that no longer works is a 401. */
async function maybeSignedIn(req, res, next) {
  const token = tokens.bearer(req);
  if (!token) return next();
  const { account, ended } = await signedIn(token);
  if (!account) return signedOut(res, ended);
  req.account = account;
  next();
}

function requireSearchPass(req, res, next) {
  if (tokens.verifySearchPass(req.get("x-search-pass"), searchLimits.visitorKey(clientIp(req)))) return next();
  captchaNeeded(res);
}

const pictureBody = express.raw({ type: "image/*", limit: "3mb" });

const searchedBy = (req) => searchLimits.searcherOf(req.account, clientIp(req));

/** Runs a search, counted against the day's limit as `item`; one that fails isn't counted. */
async function countedSearch(req, res, item, search) {
  let spent;
  try {
    spent = await searchLimits.spend(req.account, clientIp(req), item);
    res.json({ ...(await search()), usage: spent.usage });
  } catch (err) {
    if (err instanceof searchLimits.DailyLimitError) {
      return res.status(429).json({ error: err.message, code: "daily_limit", usage: err.usage });
    }
    const usage = await spent?.undo();
    if (!(err instanceof finder.FinderError)) throw err;
    res.status(err.status).json({ error: err.message, code: err.code, usage });
  }
}

// One solved captcha is good for a while, so loading another link doesn't ask again.
app.post("/api/search/pass", captchaLimit, wrap(requireCaptcha), (req, res) => {
  res.json({ pass: tokens.signSearchPass(searchLimits.visitorKey(clientIp(req))), expiresIn: config.searchPassTtlSeconds });
});

app.get(
  "/api/search/usage",
  profileLimit,
  wrap(maybeSignedIn),
  wrap(async (req, res) => {
    res.json(await searchLimits.usage(req.account, clientIp(req)));
  })
);

// Loading a link is the search that counts; choosing frames from it is free.
app.post(
  "/api/search/clips",
  searchLimit,
  requireSearchPass,
  wrap(maybeSignedIn),
  wrap(async (req, res) => {
    const reel = finder.reelOf(req.body?.url);
    if (!reel) return res.status(400).json({ error: "That isn't a link to an Instagram reel or post." });
    await countedSearch(req, res, searchLimits.itemKey("clip", reel.key), async () => {
      const { id, media } = await finder.loadClip(reel, searchLimits.visitorKey(clientIp(req)));
      const at = (path) => publicUrl(req, `api/search/clips/${id}/media/${path}`).href;
      return {
        id,
        link: reel.url,
        media: media.map(({ type, thumbnail }, index) => ({ type, url: at(index), thumbnail: thumbnail ? at(`${index}/thumbnail`) : "" })),
      };
    });
  })
);

// Only the visitor who loaded the clip knows its id.
app.get("/api/search/clips/:id/media/:index/:thumbnail(thumbnail)?", wrap(finder.streamClip));

app.post(
  "/api/search/clips/:id/matches",
  searchLimit,
  wrap(requireCaptchaToken),
  pictureBody,
  wrap(maybeSignedIn),
  wrap(async (req, res) => {
    try {
      res.json(await finder.searchFrame(req.params.id, searchLimits.visitorKey(clientIp(req)), req.body, searchedBy(req)));
    } catch (err) {
      if (!(err instanceof finder.FinderError)) throw err;
      res.status(err.status).json({ error: err.message, code: err.code });
    }
  })
);

app.post(
  "/api/search/photos",
  searchLimit,
  wrap(requireCaptchaToken),
  pictureBody,
  wrap(maybeSignedIn),
  wrap(async (req, res) => {
    const picture = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    await countedSearch(req, res, searchLimits.itemKey("photo", picture), () => photoSearch.search(picture, { searcher: searchedBy(req), kind: "photo" }));
  })
);

// Opens a result: its link is resolved here, and the page only gets a signed endpoint for the player.
app.post(
  "/api/search/results/:searchId/:resultId/play",
  searchLimit,
  wrap(requireSignedIn),
  wrap(async (req, res) => {
    const { searchId, resultId } = req.params;
    try {
      await resultPlayer.open(searchId, resultId);
    } catch (err) {
      if (!(err instanceof finder.FinderError)) throw err;
      return res.status(err.status).json({ error: err.message, code: err.code, ...resultPlayer.whereabouts(err, req.account.role === accounts.ROLES.pro) });
    }
    const play = publicUrl(req, "api/search/play");
    play.searchParams.set("token", tokens.signResultPlay(searchId, resultId));
    res.json({ play: play.href });
  })
);

// The player's endpoint for a search result, in the same shape as /api/play.
app.get(
  "/api/search/play",
  wrap(async (req, res) => {
    const claims = tokens.verifyResultPlay(String(req.query.token || ""));
    if (!claims) return res.status(401).json({ error: "This player link has expired." });
    try {
      const { result, media } = await resultPlayer.open(claims.sub, claims.result);
      res.json({ title: result.title, poster: result.thumbnail, ...playbackOf(media) });
    } catch (err) {
      if (!(err instanceof finder.FinderError)) throw err;
      res.status(err.status).json({ error: err.message, code: err.code });
    }
  })
);

// ---- Blog: public, and read by the blogsite's build as well as its visitors ----

const publicRead = (req, res, next) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Cache-Control", "public, max-age=60");
  next();
};

app.get(
  "/api/blog/posts",
  publicRead,
  wrap(async (req, res) => {
    res.json({ posts: await blog.list({ withBody: req.query.full === "1" }) });
  })
);

app.get(
  "/api/blog/posts/:slug",
  publicRead,
  wrap(async (req, res) => {
    const post = await blog.get(req.params.slug);
    if (!post) return res.status(404).json({ error: "This post doesn't exist or has been removed." });
    res.json({ post });
  })
);

// Which video a short address (<site>/<code>) opens. Public: the video's own page asks the viewer to sign in.
app.get(
  "/api/share/:code",
  shareLimit,
  wrap(async (req, res) => {
    const link = await shareLinks.find(req.params.code);
    if (!link) return res.status(404).json({ error: "This video isn't here any more." });
    if (link.kind === "video") await videos.ensureListed(link.key);
    res.json(link);
  })
);

app.post("/api/watch/pass", watchPassLimit, wrap(requireSignedIn), wrap(requireCaptcha), (req, res) => {
  res.json({ pass: tokens.signWatchPass(req.sessionId), expiresIn: config.watchPassTtlSeconds });
});

app.get(
  "/api/videos",
  ...requireViewer,
  wrap(async (req, res) => {
    const all = await videos.listEnabled();
    // Without ?page= the whole catalogue comes back, for the blogsite's image search.
    if (req.query.page === undefined) return res.json({ videos: all.map(videos.publicVideo) });
    const { q, channel, category } = req.query;
    const isHomeFeed = !String(q ?? "").trim() && !channel && !category;
    const list = isHomeFeed ? await feed.rankFor(all, req.account.publicId) : all;
    const result = videos.pageOf(all, req.query, list);
    res.json({ ...result, videos: result.videos.map(videos.publicVideo) });
  })
);

app.get(
  "/api/shorts",
  ...requireViewer,
  wrap(async (req, res) => {
    res.json(await shorts.forViewer(req.account));
  })
);

// A shared short can be older than the ones the list above holds.
app.get(
  "/api/shorts/:id",
  ...requireViewer,
  wrap(async (req, res) => {
    const short = await shorts.getForViewer(req.params.id, req.account);
    if (!short) return res.status(404).json({ error: "This short has been removed." });
    res.json({ short });
  })
);

// Counted once a short has started playing in the Shorts feed.
app.post(
  "/api/shorts/:id/view",
  wrap(requireSignedIn),
  wrap(async (req, res) => {
    if (!(await shorts.addView(req.params.id, req.account))) return res.status(404).json({ error: "Short not found" });
    res.status(204).end();
  })
);

// The Terabox Videos page: finished videos (those with a Terabox URL), a page at a time.
app.get(
  "/api/terabox/videos",
  ...requireViewer,
  wrap(async (req, res) => {
    res.json(await teraboxVideos.pageOf(req.query));
  })
);

app.get(
  "/api/terabox/videos/:key",
  ...requireViewer,
  wrap(async (req, res) => {
    const video = await teraboxVideos.get(req.params.key);
    if (!video) return res.status(404).json({ error: "This video has been removed." });
    res.json({ video });
  })
);

// Counted once a saved Terabox video has opened in the player.
app.post(
  "/api/terabox/videos/:key/view",
  wrap(requireSignedIn),
  wrap(async (req, res) => {
    if (!(await teraboxVideos.addView(req.params.key))) return res.status(404).json({ error: "Video not found" });
    rememberWatch(req.account, "terabox", req.params.key);
    res.status(204).end();
  })
);

app.get(
  "/api/videos/:tag",
  ...requireViewer,
  wrap(loadVideo),
  wrap(async (req, res) => {
    videos.addView(req.video.tag).catch((err) => console.error(`view count failed: ${err.message}`));
    rememberWatch(req.account, "video", req.video.tag);
    const related = (await feed.upNextFor(req.video, await videos.listEnabled(), req.account.publicId)).map(videos.publicVideo);
    const playing = playableFor(req.video, req.account);
    res.json({
      video: videos.publicVideo(req.video),
      ...(await accessFor(req.video, req.account)),
      related,
      ...(playing ? { play: playEndpoint(req, playing.tag, { preview: playing.preview }) } : {}),
    });
  })
);

// The Terabox tab: a member pastes a share link, the Terabox workflow finds its streams.
app.post(
  "/api/terabox",
  teraboxLimit,
  ...requireViewer,
  wrap(async (req, res) => {
    const url = terabox.shareLink(req.body?.url);
    if (!url) return res.status(400).json({ error: "That isn't a Terabox share link." });
    const data = terabox.cookieList(req.body?.data);
    if (!data) return res.status(400).json({ error: "Couldn't get Terabox ready in your browser. Reload the page and try again." });

    let video;
    try {
      video = await terabox.resolve(url, data);
    } catch (err) {
      console.error(`terabox ${url}: ${err.message}`);
      if (err instanceof terabox.TeraboxMissingError) return res.status(503).json({ error: "Watching Terabox links isn't set up yet." });
      if (err instanceof terabox.TeraboxBusyError) {
        return res.status(503).json({ error: "Terabox videos are busy right now. Please try again in a few hours." });
      }
      return res.status(502).json({ error: "This Terabox video couldn't be opened. Check the link and try again in a moment." });
    }
    const play = publicUrl(req, "api/terabox/play");
    play.searchParams.set("id", terabox.keep(video));
    res.json({ title: video.title, poster: video.poster, play: play.href });
  })
);

// The player's endpoint for a resolved Terabox video, in the same shape as /api/play.
app.get("/api/terabox/play", (req, res) => {
  const video = terabox.find(String(req.query.id || ""));
  if (!video) return res.status(404).json({ error: "This Terabox link has expired. Paste it again on the Terabox page." });
  res.json({
    title: video.title,
    poster: video.poster,
    source: { url: video.qualities[0].url, qualities: video.qualities },
  });
});

const TRY_AGAIN = "The video didn't load. Refresh to try again.";

// The player's endpoint. Only here is the real URL read and resolved.
app.get(
  "/api/play",
  wrap(async (req, res) => {
    const play = tokens.verifyPlay(String(req.query.token || ""));
    if (!play) return res.status(401).json({ error: "This player link has expired." });
    const video = await videos.get(play.sub);
    if (!video) return res.status(404).json({ error: "This video has been removed." });

    let media;
    try {
      media = await playable(video);
    } catch (err) {
      console.error(`play ${video.tag}: ${err.message}`);
      if (err.temporary) return res.status(503).json({ error: TRY_AGAIN, retry: true });
      return res.status(502).json({ error: "The video host did not respond. Please try again in a moment." });
    }

    // A stream whose host refuses the news site can't play there; the player sends the visitor
    // to the Telegram Mini App instead, which opens it in the browser after an ad.
    const external = telegram.enabled() ? { url: telegram.appLink(video.tag) } : null;
    const blocked = Boolean(external && media.source && (await telegram.blocksNewsSite(media.source)));
    const { source, ...playback } = playbackOf(media);

    const related = play.preview ? [] : await feed.upNextFor(video, await videos.listEnabled());
    res.json({
      title: video.title,
      description: video.description,
      channel: video.category?.name || "",
      publishedAt: video.createdAt,
      poster: video.thumbnail,
      ...playback,
      ...(source && !blocked ? { source } : {}),
      ...(external ? { external } : {}),
      related: related.map((item) => ({
        title: item.title,
        href: watchUrl(item.tag),
        poster: item.thumbnailSmall || item.thumbnail,
        channel: item.category?.name || "",
        ...(item.durationSeconds ? { duration: item.durationSeconds } : {}),
      })),
    });
  })
);

// Telegram Mini App: what to show before the ad, then the link to open after it.
function appVideo(req, res) {
  const app = tokens.verifyApp(String(req.body?.token ?? req.query.token ?? ""));
  if (!app) {
    res.status(401).json({ error: "This link has expired. Go back to the video and try again." });
    return null;
  }
  if (!telegram.validInitData(req.body?.initData ?? req.query.initData)) {
    res.status(403).json({ error: "Open this inside Telegram." });
    return null;
  }
  return app.sub;
}

app.get(
  "/api/app/video",
  wrap(async (req, res) => {
    const tag = appVideo(req, res);
    if (!tag) return;
    const video = await videos.get(tag);
    if (!video) return res.status(404).json({ error: "This video has been removed." });
    res.json({ title: video.title, poster: video.thumbnail, channel: video.category?.name || "", durationSeconds: video.durationSeconds });
  })
);

app.post(
  "/api/app/claim",
  accountLimit,
  wrap(async (req, res) => {
    const tag = appVideo(req, res);
    if (!tag) return;
    const video = await videos.get(tag);
    if (!video) return res.status(404).json({ error: "This video has been removed." });
    try {
      const media = await playable(video);
      // A resolve link answers with JSON for the player, not a page the browser can open.
      if (media.resolve) return res.status(409).json({ error: "This video can only be watched on our website." });
      res.json({ url: media.embed || media.source });
    } catch (err) {
      console.error(`app claim ${tag}: ${err.message}`);
      if (err.temporary) return res.status(503).json({ error: TRY_AGAIN, retry: true });
      res.status(502).json({ error: "The video host did not respond. Please try again in a moment." });
    }
  })
);

// Links shared as /r/<tag> still work: they open the video on the blogsite, and any other page goes to its home.
// Temporary redirects so browsers don't pin them.
app.get("/r/:tag", (req, res) => res.redirect(302, watchUrl(req.params.tag)));
app.get(/^\/(?!api(\/|$)|healthz$)/, (req, res) => res.redirect(302, config.newsSite));

app.use((req, res) => res.status(404).json({ error: "Not found" }));

app.use((err, req, res, next) => {
  if (err.type === "entity.too.large") return res.status(413).json({ error: "That's too large. Try a smaller picture." });
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: "Something went wrong." });
});

const STOP_WITHIN_MS = 8 * 1000;

async function start() {
  await db.start();
  await accounts.start();
  await sessions.start();
  await blog.start();
  searchLimits.start();
  visits.start();
  geoip.start();
  const server = app.listen(config.port, () => {
    console.log(`server on http://localhost:${config.port}`);
    console.log(`blogsite:    ${config.newsSite}`);
    console.log(`telegram:    ${config.telegramAppUrl || "(off)"}`);
    console.log(`payments:    ${pro.enabled() ? `Dodo (${pro.mode()})` : "(off)"}`);
    console.log(`video search: ${config.studio.url && config.studio.reelDownloadKey ? config.studio.url : "(off)"}`);
    console.log(`photo search: ${config.studio.url && config.studio.photoSearchKey ? config.studio.url : "(off)"}`);
    console.log(`ad-free key: ${JSON.stringify(adFree.publicKey())}`);
    console.log(config.captchaDevBypass ? "captcha:     BYPASSED (CAPTCHA_DEV_BYPASS=true)" : `captcha:     live, sitekey ${config.turnstileSitekey}`);
  });
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => {
      server.close(() => db.close().finally(() => process.exit(0)));
      // A clip still streaming would hold it open.
      setTimeout(() => process.exit(0), STOP_WITHIN_MS).unref();
    });
  }
}

start().catch((err) => {
  console.error(`Startup failed: ${err.message}`);
  process.exit(1);
});
