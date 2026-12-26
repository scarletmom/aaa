const { getPool } = require("./db");
const { runWorkflow, inputSettings } = require("./engine/engine");
const { matchUrl, qualitiesOf, episodesOf } = require("./engine/helpers");

const LIST_TTL_MS = 30 * 1000;
const MAX_CACHE_ENTRIES = 2000;
// A visitor waits on these runs, so a Repeat until step may poll for this long at most.
const DELIVERY_POLL_LIMIT_MS = 15000;

let cachedList = null;
const byIdCache = new Map();
const results = new Map();

function toWorkflow(row) {
  let definition = {};
  try {
    definition = JSON.parse(row.definition);
  } catch {
    console.error(`workflow ${row.id} has an unreadable definition`);
  }
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    active: Boolean(row.is_active),
    // Studio's "Use for" setting; workflows saved before it existed are delivery workflows.
    usage: Array.isArray(definition.usage) && definition.usage.length ? definition.usage : ["delivery"],
    nodes: Array.isArray(definition.nodes) ? definition.nodes : [],
    connections: Array.isArray(definition.connections) ? definition.connections : [],
    updatedAt: row.updated_at,
  };
}

// Same order linkproxy resolves in (by name), so both pick the same workflow for a URL.
async function activeWorkflows() {
  if (cachedList && Date.now() - cachedList.loadedAt < LIST_TTL_MS) return cachedList.workflows;
  const { rows } = await getPool().query("SELECT id, name, slug, is_active, definition, updated_at FROM workflows WHERE is_active");
  const workflows = rows.map(toWorkflow).sort((a, b) => a.name.localeCompare(b.name));
  cachedList = { workflows, loadedAt: Date.now() };
  return cachedList.workflows;
}

// Cached per workflow version, so an edit in linkproxy is never answered from an old run.
async function run(workflow, input) {
  const { cacheSeconds } = inputSettings(workflow);
  const key = `${workflow.id}:${new Date(workflow.updatedAt).getTime()}:${JSON.stringify(input)}`;
  const hit = results.get(key);
  if (cacheSeconds > 0 && hit && hit.expiresAt > Date.now()) return hit.execution;

  const execution = await runWorkflow(workflow, input, { mode: "server", pollLimitMs: DELIVERY_POLL_LIMIT_MS });
  if (cacheSeconds > 0 && execution.status === "success") {
    if (results.size >= MAX_CACHE_ENTRIES) results.clear();
    results.set(key, { execution, expiresAt: Date.now() + cacheSeconds * 1000 });
  }
  return execution;
}

const httpUrl = (value) => (typeof value === "string" && /^https?:\/\//i.test(value.trim()) ? value.trim() : "");

// Mirrors linkproxy's /resolve: the first active workflow whose Input node matches the URL.
// Resolves to { url, resolve, qualities, episodes }; the rest are empty unless the workflow returned them.
// `resolve` is a link the viewer's browser calls for the real { url, qualities }, e.g. a Worker with a token.
async function resolveUrl(url) {
  const unchanged = { url, resolve: "", qualities: [], episodes: [] };
  for (const workflow of await activeWorkflows()) {
    if (!workflow.usage.includes("delivery")) continue;
    const settings = inputSettings(workflow);
    if (!matchUrl(settings.matchType, settings.matchValue, url)) continue;

    const execution = await run(workflow, { url });
    if (execution.status !== "success") {
      const message = execution.error?.message;
      console.error(`workflow "${workflow.name}" failed for ${url}: ${message}`);
      // A timeout, block or host error gets "try again" rather than the original page, which would fail the same way.
      const temporary = Boolean(execution.error?.temporary);
      if (settings.onError === "original" && !temporary) return unchanged;
      throw Object.assign(new Error(`Workflow "${workflow.name}" failed: ${message}`), { temporary });
    }
    const response = execution.response;
    if (response.mode === "redirect") return { ...unchanged, url: response.url || url };
    const result = response.body?.url ?? response.url;
    return {
      url: typeof result === "string" && result ? result : url,
      resolve: httpUrl(response.body?.resolve),
      qualities: qualitiesOf(response.body?.qualities),
      episodes: episodesOf(response.body?.episodes),
    };
  }
  return unchanged;
}

// Old ad-site links: "/player/?url=<stream>" carries the stream, "/embed/?url=<page>" an iframe page.
function innerUrl(target) {
  const match = /[?&]url=(.*)$/.exec(target);
  if (!match) return null;
  let inner = match[1];
  try {
    inner = decodeURIComponent(inner);
  } catch {}
  inner = inner.trim();
  return /^https?:\/\//i.test(inner) ? inner : null;
}

function isEmbedLink(target) {
  try {
    return new URL(target).pathname.startsWith("/embed/");
  } catch {
    return false;
  }
}

// What the news player needs for a post: a stream to play, or a page to show in an iframe.
// An Iframe post's page goes through the Delivery workflows only when the post has Run workflow on.
async function playable({ realUrl, realUrlType = "player", runWorkflow = false }) {
  if (isEmbedLink(realUrl)) return { embed: innerUrl(realUrl) || realUrl, episodes: [] };
  if (realUrlType === "iframe") {
    if (!runWorkflow) return { embed: realUrl, episodes: [] };
    const { url, episodes } = await resolveUrl(realUrl);
    return { embed: url, episodes };
  }
  const { url, resolve, qualities, episodes } = await resolveUrl(innerUrl(realUrl) || realUrl);
  return resolve ? { resolve, episodes } : { source: url, qualities, episodes };
}

const bareUrl = (url) => String(url).trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");

/**
 * Like `playable`, for a link the visitor must never get: `resolveUrl` hands back the link itself when no workflow
 * matches it or one gives up on it, and here that is an error. `iframe` says the link leads to a page, not a stream.
 */
async function resolvedOnly(realUrl, { iframe = false } = {}) {
  const isNew = (url) => Boolean(url) && bareUrl(url) !== bareUrl(realUrl);
  const { url, resolve, ...lists } = await resolveUrl(realUrl);
  const [qualities, episodes] = [lists.qualities, lists.episodes].map((list) => list.filter((item) => isNew(item.url)));
  if (isNew(resolve)) return { resolve, episodes };
  const source = [url, qualities[0]?.url].find(isNew);
  if (!source) throw new Error(`no active Delivery workflow resolved ${realUrl}`);
  return iframe ? { embed: source, episodes } : { source, qualities, episodes };
}

// A built-in workflow by its fixed id, switched on or not, cached like the active list.
async function workflowById(id) {
  const hit = byIdCache.get(id);
  if (hit && Date.now() - hit.loadedAt < LIST_TTL_MS) return hit.workflow;
  const { rows } = await getPool().query("SELECT id, name, slug, is_active, definition, updated_at FROM workflows WHERE id = ?", [id]);
  const workflow = rows[0] ? toWorkflow(rows[0]) : null;
  byIdCache.set(id, { workflow, loadedAt: Date.now() });
  return workflow;
}

module.exports = { playable, resolvedOnly, resolveUrl, workflowById, run };
