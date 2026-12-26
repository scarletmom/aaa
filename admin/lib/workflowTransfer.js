// Moves workflows between databases and workspaces as one JSON file. Variables, API keys and run history stay behind.
const crypto = require("node:crypto");
const store = require("./store");
const variables = require("./variables");
const { NODE_TYPES } = require("./nodes");
const { usageOf } = require("./usage");

const FORMAT = "studio-workflows";
const VERSION = 1;
const MAX_WORKFLOWS = 500;
// Ids also name files in data/workflows, so nothing else may get through.
const ID = /^[A-Za-z0-9_-]{1,32}$/;
const EXPRESSION = /\{\{[\s\S]+?\}\}/;
// Matched against JSON text, where the quotes in $env["NAME"] arrive escaped.
const ENV_NAME = /\$env(?:\.([A-Za-z_]\w*)|\[\s*\\?['"]([A-Za-z_]\w*)\\?['"]\s*\])/g;

class TransferError extends Error {}

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function exportFile(ids) {
  const workflows = [...new Set(ids)].map((id) => store.get(String(id))).filter(Boolean);
  if (!workflows.length) throw new TransferError("Pick at least one workflow to export.");
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    workflows: workflows.map(({ id, name, slug, usage, menu, nodes, connections }) => ({ id, name, slug, usage, menu, nodes, connections })),
  };
}

function entriesOf(data) {
  if (isPlainObject(data) && data.format !== undefined && data.format !== FORMAT) throw new TransferError("This isn't a workflow export file.");
  if (isPlainObject(data) && data.version > VERSION) throw new TransferError("This file was made by a newer version of Studio. Update this one first.");
  // Also reads a bare workflow or a list of them, such as a file from data/workflows.
  const entries = Array.isArray(data) ? data : Array.isArray(data?.workflows) ? data.workflows : isPlainObject(data) && Array.isArray(data.nodes) ? [data] : [];
  if (!entries.length) throw new TransferError("There are no workflows in this file.");
  if (entries.length > MAX_WORKFLOWS) throw new TransferError(`Import up to ${MAX_WORKFLOWS} workflows at a time.`);
  return entries;
}

function nodeProblem(node, seen) {
  if (!isPlainObject(node) || typeof node.id !== "string" || !node.id) return "a step has no id";
  if (seen.has(node.id)) return `two steps share the id “${node.id}”`;
  if (typeof node.name !== "string" || !node.name) return "a step has no name";
  if (!Object.hasOwn(NODE_TYPES, node.type)) return `“${node.name}” is an unknown kind of step (${node.type})`;
  if (!Array.isArray(node.position) || node.position.length !== 2 || !node.position.every(Number.isFinite)) return `“${node.name}” has no position`;
  if (node.params !== undefined && !isPlainObject(node.params)) return `“${node.name}” has unreadable settings`;
  return null;
}

function structureProblem(entry) {
  if (!isPlainObject(entry)) return "it isn't a workflow";
  if (typeof entry.name !== "string" || !entry.name.trim()) return "it has no name";
  if (!Array.isArray(entry.nodes) || !Array.isArray(entry.connections ?? [])) return "its steps are missing";
  const ids = new Set();
  for (const node of entry.nodes) {
    const problem = nodeProblem(node, ids);
    if (problem) return problem;
    ids.add(node.id);
  }
  if (entry.nodes.filter((node) => node.type === "input").length !== 1) return "it needs exactly one Input step";
  for (const link of entry.connections ?? []) {
    if (!ids.has(link?.from) || !ids.has(link?.to)) return "a connection points at a step that isn't there";
    if (link.output !== undefined && !(Number.isInteger(link.output) && link.output >= 0)) return "a connection has an unreadable output";
  }
  return null;
}

const definitionOf = (entry) => ({
  name: entry.name.trim(),
  slug: typeof entry.slug === "string" ? entry.slug : "",
  usage: usageOf(entry),
  menu: Boolean(entry.menu),
  nodes: entry.nodes.map(({ id, type, name, position, params }) => ({ id, type, name, position, params: params ?? {} })),
  connections: (entry.connections ?? []).map(({ from, to, output }) => (output ? { from, to, output } : { from, to })),
});

/** `problemOf(id, workflow)` is the check a normal save goes through. */
function readEntries(data, problemOf) {
  return entriesOf(data).map((entry, index) => {
    const id = typeof entry?.id === "string" && ID.test(entry.id) ? entry.id : null;
    const broken = structureProblem(entry);
    if (broken) return { index, id, name: String(entry?.name || `Workflow ${index + 1}`), steps: 0, problem: `Can't be read: ${broken}.` };
    const definition = definitionOf(entry);
    return { index, id, name: definition.name, steps: definition.nodes.length, definition, problem: problemOf(id, definition) || null };
  });
}

function missingVariables(entries) {
  const known = variables.values();
  const missing = new Set();
  for (const { definition } of entries) {
    if (!definition) continue;
    for (const [, dotted, quoted] of JSON.stringify(definition.nodes).matchAll(ENV_NAME)) {
      const name = dotted || quoted;
      const fromEnv = name.startsWith("WF_") && process.env[name] !== undefined;
      if (!Object.hasOwn(known, name) && !fromEnv) missing.add(name);
    }
  }
  return [...missing].sort();
}

/** What an import would do, without saving anything. */
function preview(data, { problemOf }) {
  const entries = readEntries(data, problemOf);
  return {
    workflows: entries.map(({ index, id, name, steps, problem }) => ({ index, name, steps, problem, existing: (id && store.get(id)?.name) || null })),
    missingVariables: missingVariables(entries),
  };
}

/**
 * Saves the workflows at `picked` (positions in the file). One whose id is already here is replaced when `replace` is
 * set, keeping its address and on/off state, and added as a copy otherwise. Added workflows start paused.
 */
async function importFile(data, { picked, replace, problemOf, onReplaced }) {
  const wanted = new Set(Array.isArray(picked) ? picked : []);
  const entries = readEntries(data, problemOf).filter((entry) => wanted.has(entry.index));
  if (!entries.length) throw new TransferError("Pick at least one workflow to import.");
  const broken = entries.find((entry) => entry.problem);
  if (broken) throw new TransferError(`“${broken.name}”: ${broken.problem}`);

  const targets = new Map();
  const used = new Set();
  for (const entry of entries) {
    const keepsId = entry.id && !used.has(entry.id) && (replace || !store.get(entry.id));
    entry.target = keepsId ? entry.id : crypto.randomBytes(6).toString("hex");
    used.add(entry.target);
    if (entry.id && !targets.has(entry.id)) targets.set(entry.id, entry.target);
  }

  const imported = [];
  const missingWorkflows = [];
  for (const { target, definition } of entries) {
    for (const node of definition.nodes) {
      if (node.type !== "subworkflow" || !node.params.workflow) continue;
      const ref = node.params.workflow;
      if (targets.has(ref)) node.params = { ...node.params, workflow: targets.get(ref) };
      else if (!EXPRESSION.test(ref) && !store.get(ref) && !store.bySlug(ref)) missingWorkflows.push({ workflow: definition.name, step: node.name });
    }
    const existing = store.get(target);
    const saved = await store.save({ ...definition, active: existing?.active ?? false, slug: existing?.slug || definition.slug }, target);
    if (existing) onReplaced(target);
    imported.push({ id: saved.id, name: saved.name, replaced: Boolean(existing) });
  }
  return { imported, missingVariables: missingVariables(entries), missingWorkflows };
}

module.exports = { TransferError, exportFile, preview, importFile };
