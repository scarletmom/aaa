const CURL_HEADERS = { "User-Agent": "curl/8.5.0", Accept: "*/*" };

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

const STRATEGIES = [
  { name: "default", headers: {} },
  { name: "curl headers", headers: CURL_HEADERS },
  { name: "browser headers", headers: BROWSER_HEADERS },
];

function isChallenge(res, body) {
  if (res.headers.get("cf-mitigated") === "challenge") return true;
  return [403, 503].includes(res.status) && /Just a moment|cf-chl|challenge-platform/i.test(body);
}

function parseBody(text, contentType) {
  if (contentType?.includes("application/json")) {
    try {
      return JSON.parse(text);
    } catch {}
  }
  return text;
}

export async function send(url, options) {
  try {
    // Redirects are handled manually so Set-Cookie on a 30x response isn't lost.
    const res = await fetch(url, { ...options, redirect: "manual" });
    const text = await res.text();

    if (isChallenge(res, text)) {
      return { ok: false, status: res.status, result: "BLOCKED", data: "Cloudflare challenge" };
    }
    if (res.status >= 400) {
      return { ok: false, status: res.status, result: "ERROR", data: parseBody(text, res.headers.get("content-type")) };
    }
    return {
      ok: true,
      status: res.status,
      result: "OK",
      cookies: res.headers.getSetCookie(),
      headers: Object.fromEntries(res.headers),
      data: parseBody(text, res.headers.get("content-type")),
    };
  } catch (e) {
    return { ok: false, status: 0, result: "ERROR", data: e.message };
  }
}

function describe(failure) {
  const detail = typeof failure.data === "string" ? failure.data.slice(0, 200) : "see target response";
  return `${failure.result} (${failure.status}): ${detail}`;
}

// Tries each strategy in order; returns the first one whose `extract` yields a value.
export async function fetchWithFallback({ url, method = "GET", headers = {}, body, extract }) {
  const failures = {};
  let last;

  for (const strategy of STRATEGIES) {
    const request = { url, method, headers: { ...headers, ...strategy.headers }, body };
    last = await send(url, request);

    if (last.ok) {
      const value = extract ? await extract({ ...last, request }) : last.data;
      if (value != null && value.length !== 0) {
        return { status: last.status, result: "OK", data: value, via: strategy.name };
      }
      last = { ...last, ok: false, result: "ERROR", data: "Response had no usable value (e.g. no Set-Cookie)" };
    }

    failures[strategy.name] = describe(last);
  }

  return { status: last.status || 502, result: last.result, data: failures };
}
