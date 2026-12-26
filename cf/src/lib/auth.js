// Same HS256 secret and audiences the account server uses in lib/tokens.js (signAccount, signWatchPass).
const ACCOUNT = "videos-account";
const WATCH_PASS = "watch-pass";
const encoder = new TextEncoder();
const keys = new Map();

function base64UrlToBytes(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

const decodeJson = (part) => JSON.parse(new TextDecoder().decode(base64UrlToBytes(part)));

function hmacKey(secret) {
  if (!keys.has(secret)) {
    keys.set(secret, crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]));
  }
  return keys.get(secret);
}

/** The token's claims when the signature, `audience` and expiry are valid, otherwise null. */
async function verifyJwt(token, secret, audience) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  try {
    if (decodeJson(header).alg !== "HS256") return null;
    const signed = encoder.encode(`${header}.${payload}`);
    if (!(await crypto.subtle.verify("HMAC", await hmacKey(secret), base64UrlToBytes(signature), signed))) return null;

    const claims = decodeJson(payload);
    const now = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== "number" || claims.exp <= now) return null;
    if (typeof claims.nbf === "number" && claims.nbf > now) return null;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    return audiences.includes(audience) ? claims : null;
  } catch {
    return null;
  }
}

export async function authenticate(request, env) {
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return { ok: false, error: "Missing Bearer token.", code: "token_required" };
  if (!env.JWT_SECRET) return { ok: false, error: "Worker has no JWT_SECRET configured.", code: "misconfigured" };
  const claims = await verifyJwt(token, env.JWT_SECRET, ACCOUNT);
  if (!claims) return { ok: false, error: "Invalid or expired token.", code: "invalid_token" };
  // The server gives this sign-in a pass for each captcha it solves.
  const pass = await verifyJwt(new URL(request.url).searchParams.get("pass") || "", env.JWT_SECRET, WATCH_PASS);
  if (!pass?.sid || pass.sid !== claims.sid) return { ok: false, error: "Please complete the quick check and try again.", code: "captcha_needed" };
  return { ok: true, claims };
}
