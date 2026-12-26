const store = require("./store");
const { runWorkflow, inputSettings } = require("./engine");
const { matchUrl, qualitiesOf, episodesOf } = require("./helpers");
const { usedFor } = require("./usage");
const context = require("./context");
const variables = require("./variables");

const MAX_CACHE_ENTRIES = 2000;
// A visitor waits on a delivery run, so a Repeat until step there may poll for this long at most.
const DELIVERY_POLL_LIMIT_MS = 15000;
const cacheOf = () => context.current().local("resolverCache", () => new Map());

function forgetCache(workflowId) {
  const cache = cacheOf();
  for (const key of cache.keys()) if (key.startsWith(`${workflowId}:`)) cache.delete(key);
}

async function run(workflow, input, mode, options = {}) {
  const { cacheSeconds } = inputSettings(workflow);
  const cache = cacheOf();
  const key = `${workflow.id}:${JSON.stringify(input)}`;
  const hit = cache.get(key);
  if (cacheSeconds > 0 && hit && hit.expiresAt > Date.now()) return { ...hit.execution, cached: true };

  const finished = await runWorkflow(workflow, input, { mode, ...options });
  // History's copy cuts long strings short; the caller gets the whole response, such as a base64 image.
  const execution = { ...store.record(finished), response: variables.redact(finished.response) };
  if (cacheSeconds > 0 && execution.status === "success") {
    if (cache.size >= MAX_CACHE_ENTRIES) cache.clear();
    cache.set(key, { execution, expiresAt: Date.now() + cacheSeconds * 1000 });
  }
  return execution;
}

// Runs the first active workflow whose Input node matches the URL.
// `failed` means the workflow errored and its Input node is not set to fall back to the original.
async function resolveUrl(url, input = { url }, mode = "resolve") {
  for (const workflow of store.list()) {
    if (!workflow.active || !usedFor(workflow, "delivery")) continue;
    const settings = inputSettings(workflow);
    if (!matchUrl(settings.matchType, settings.matchValue, url)) continue;

    const execution = await run(workflow, input, mode, { pollLimitMs: DELIVERY_POLL_LIMIT_MS });
    const meta = { matched: true, workflow: workflow.name, workflowId: workflow.id, executionId: execution.id, durationMs: execution.durationMs };
    if (execution.status !== "success") {
      const error = execution.error?.message;
      console.error(`workflow "${workflow.name}" failed for ${url}: ${error}`);
      if (settings.onError === "original") return { ...meta, url, error, fallback: true };
      return { ...meta, failed: true, error, node: execution.error?.nodeName };
    }
    const response = execution.response;
    const result = response.mode === "redirect" ? response.url : response.body?.url ?? response.url;
    const redirect = response.mode === "redirect";
    const qualities = redirect ? [] : qualitiesOf(response.body?.qualities);
    const episodes = redirect ? [] : episodesOf(response.body?.episodes);
    return { ...meta, url: result || url, qualities, episodes, data: response.body ?? null, cached: Boolean(execution.cached) };
  }
  return { matched: false, url };
}

module.exports = { run, forgetCache, resolveUrl };
