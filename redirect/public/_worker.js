// Sends every address of the old videos site to its place on the new one, NEW_SITE_URL.
function newPath(url) {
  const [page, id] = url.pathname.split("/").filter(Boolean);
  const query = url.searchParams;
  const oldId = page === "watch" || page === "watch.html" ? query.get("v") : null;
  query.delete("v");

  if (page === "r" && id) return ["/videos/", "v", id];
  if (oldId) return ["/videos/", "v", oldId];
  if (page === "c" && id) return ["/videos/", "category", id];
  if (page === "c") return ["/videos/", "tab", "channels"];
  return ["/"];
}

function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    let target;
    try {
      target = new URL(env.NEW_SITE_URL);
    } catch {
      return new Response("Set NEW_SITE_URL to the new site's address, e.g. https://iplays.link", { status: 503 });
    }
    if (target.host === url.host) return new Response("NEW_SITE_URL points back at this site", { status: 503 });

    const [path, name, value] = newPath(url);
    const location = new URL(path, target.origin);
    if (name) location.searchParams.set(name, decode(value));
    // Keeps campaign tags such as utm_source.
    for (const [key, extra] of url.searchParams) if (key !== name) location.searchParams.append(key, extra);

    // An hour, so browsers don't hold on to an old NEW_SITE_URL for good.
    return new Response(null, { status: 301, headers: { Location: location.href, "Cache-Control": "public, max-age=3600" } });
  },
};
