import { toCookieHeader } from "../lib/cookies.js";

const QUALITIES = ["2160", "720", "480"];
const MP4_PATTERN = /(?:https?:)?\\?\/\\?\/[^\s"'<>()]+?_(2160|720|480)m\.mp4(?:\?[^\s"'<>()\\]*)?/g;

// Pages often embed URLs inside JSON or HTML attributes, so undo those escapes.
const normalize = (raw) => {
  const url = raw.replace(/\\\//g, "/").replace(/&amp;/g, "&").replace(/\.mp4(?=\?|$)/, ".mp4/");
  return url.startsWith("//") ? `https:${url}` : url;
};

function extractQualities(html) {
  const found = {};
  for (const [raw, quality] of html.matchAll(MP4_PATTERN)) {
    found[quality] ??= normalize(raw);
  }
  return QUALITIES.filter((q) => found[q]).map((q) => ({ label: `${q}p`, url: found[q] }));
}

// Falls back to the original URL when the server doesn't redirect, so the client still gets a link.
async function resolveLocation(url, headers) {
  try {
    const res = await fetch(url, { headers, redirect: "manual" });
    await res.body?.cancel();
    const location = res.headers.get("location");
    return location ? new URL(location, url).href : url;
  } catch {
    return url;
  }
}

function targetUrl({ params }) {
  try {
    const url = new URL(params.get("url"));
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export default {
  url: targetUrl,
  params: ["url"],

  extract: async ({ data, cookies, request }) => {
    if (typeof data !== "string") return null;
    const found = extractQualities(data);
    if (!found.length) return null;

    const headers = { ...request.headers, Referer: request.url };
    const cookie = toCookieHeader(cookies);
    if (cookie) headers.Cookie = cookie;

    const qualities = await Promise.all(
      found.map(async ({ label, url }) => ({ label, url: await resolveLocation(url, headers) }))
    );
    const preferred = qualities.find((q) => q.label === "720p") ?? qualities[0];
    return { url: preferred.url, qualities };
  },
};
