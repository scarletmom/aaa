import types from "./types/index.js";
import { fetchWithFallback, send } from "./lib/fetcher.js";
import { reply } from "./lib/response.js";
import { preflight, withCors } from "./lib/cors.js";
import { authenticate } from "./lib/auth.js";

async function handle(request, env, ctx) {
  const auth = await authenticate(request, env);
  if (!auth.ok) return reply(401, "UNAUTHORIZED", { error: auth.error, code: auth.code });

  const params = new URL(request.url).searchParams;
  const type = params.get("type");
  const available = Object.keys(types).join(", ");

  if (!type) return reply(400, "ERROR", `Missing ?type parameter. Available: ${available}`);

  const config = types[type];
  if (!config) return reply(400, "ERROR", `Unknown type "${type}". Available: ${available}`);

  const missing = (config.params || []).filter((name) => !params.get(name));
  if (missing.length) return reply(400, "ERROR", `Type "${type}" requires: ${missing.map((n) => `?${n}`).join(", ")}`);

  const target = typeof config.url === "function" ? config.url({ params }) : config.url;
  if (!target) return reply(400, "ERROR", `Type "${type}" got an invalid URL.`);

  const first = await fetchWithFallback({ ...config, url: target });
  if (first.result !== "OK" || !config.next) {
    return reply(first.status, first.result, first.data, first.result === "OK" ? 200 : 502, first.via);
  }

  const { url, ...options } = config.next({ data: first.data, params });
  if (!url) return reply(500, "ERROR", `Type "${type}" has no follow-up URL configured.`);

  const second = await send(url, options);
  if (second.ok && config.afterReply) {
    // waitUntil lets the work finish after the response is sent, without holding the viewer up.
    ctx.waitUntil(config.afterReply({ data: second.data, params, env }).catch((err) => console.error(`${type} afterReply failed: ${err.message}`)));
  }
  return reply(second.status || 502, second.result, second.data, second.ok ? 200 : 502, first.via);
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") return preflight(request, env);
    return withCors(request, env, await handle(request, env, ctx));
  },
};
