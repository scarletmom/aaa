// Calls the admin's workflows that are exposed as an API, for Video Search and Photo Search.
const { config } = require("./config");

const TIMEOUT_MS = 90 * 1000;

/** A problem whose message is for the visitor. */
class FinderError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Runs the workflow `id` with its own `key` and resolves to what its Output step returned. */
async function runWorkflow(id, key, input) {
  const response = await fetch(new URL(`run/${id}`, config.studio.url), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${id} answered HTTP ${response.status}: ${result?.error || "no message"}`);
  return result;
}

module.exports = { FinderError, runWorkflow };
