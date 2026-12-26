// Apps: the servers behind the project's sites (test, production, …) and the workspace each one uses. A server asks here
// with its own key, on starting and every few seconds after (server/run.js), so picking another workspace moves it.
const crypto = require("node:crypto");
const db = require("./site/db");
const context = require("./context");
const workspaces = require("./workspaces");

const { WorkspaceError, mainPool } = workspaces;

const PREFIX = "app_";
// The workflows a site's server calls over /run/<id>; an app's key runs these and nothing else.
const SERVER_WORKFLOWS = new Set(["reel-download", "photo-search"]);

const hashOf = (key) => crypto.createHash("sha256").update(String(key)).digest("hex");

// id -> { seenAt, running, problem }: what each server said last. It says it again within seconds of a restart here.
const reports = new Map();

const setupProblem = () => (context.defaultWorkspace.connection ? null : "Apps need the default database. Set DATABASE_URL in .env.");

const toPublic = (row) => ({
  id: row.id,
  name: row.name,
  workspaceId: row.workspace_id,
  keyHint: row.key_hint,
  report: reports.get(row.id) || null,
});

async function list() {
  if (setupProblem()) return [];
  const { rows } = await mainPool().query("SELECT * FROM studio_apps ORDER BY created_at, id");
  return rows.map(toPublic);
}

async function rowOf(id) {
  const { rows: [row] } = await mainPool().query("SELECT * FROM studio_apps WHERE id = ?", [id]);
  if (!row) throw new WorkspaceError("That app doesn't exist any more.", 404);
  return row;
}

async function usableWorkspace(id) {
  const workspace = workspaces.find(id);
  if (!workspace) throw new WorkspaceError("That workspace doesn't exist any more.", 404);
  await workspaces.ensurePepper(workspace);
  return workspace;
}

function newKey() {
  const key = PREFIX + crypto.randomBytes(32).toString("base64url");
  return { key, hash: hashOf(key), hint: `${PREFIX}••••${key.slice(-4)}` };
}

/** The only answers with the key itself are this one and `replaceKey`'s. */
async function create(input = {}) {
  const problem = setupProblem();
  if (problem) throw new WorkspaceError(problem, 409);
  const name = workspaces.cleanName(input.name, "app");
  const workspace = await usableWorkspace(input.workspaceId);
  const taken = new Set((await list()).map((app) => app.id));
  const id = workspaces.uniqueId(name, (candidate) => taken.has(candidate));
  const { key, hash, hint } = newKey();
  await mainPool().query("INSERT INTO studio_apps (id, name, workspace_id, key_hash, key_hint) VALUES (?, ?, ?, ?, ?)", [id, name, workspace.id, hash, hint]);
  return { ...toPublic(await rowOf(id)), key };
}

async function update(id, input = {}) {
  const row = await rowOf(id);
  const name = input.name === undefined ? row.name : workspaces.cleanName(input.name, "app");
  const workspaceId = input.workspaceId === undefined || input.workspaceId === row.workspace_id ? row.workspace_id : (await usableWorkspace(input.workspaceId)).id;
  await mainPool().query("UPDATE studio_apps SET name = ?, workspace_id = ?, updated_at = NOW() WHERE id = ?", [name, workspaceId, id]);
  return toPublic({ ...row, name, workspace_id: workspaceId });
}

async function replaceKey(id) {
  await rowOf(id);
  const { key, hash, hint } = newKey();
  await mainPool().query("UPDATE studio_apps SET key_hash = ?, key_hint = ?, updated_at = NOW() WHERE id = ?", [hash, hint, id]);
  return { ...toPublic(await rowOf(id)), key };
}

async function remove(id) {
  await rowOf(id);
  await mainPool().query("DELETE FROM studio_apps WHERE id = ?", [id]);
  reports.delete(id);
  return true;
}

/** Throws while an app uses the workspace: its server would have nowhere to go. */
async function requireUnused(workspaceId) {
  const users = (await list()).filter((app) => app.workspaceId === workspaceId).map((app) => app.name);
  if (users.length) throw new WorkspaceError(`${users.join(" and ")} ${users.length === 1 ? "uses" : "use"} this workspace. Pick another one under Settings → Apps first.`, 409);
}

// Read from the database each time, so a replaced key stops working at once.
async function byKey(key) {
  if (setupProblem() || !String(key || "").startsWith(PREFIX)) return null;
  const { rows: [row] } = await mainPool().query("SELECT * FROM studio_apps WHERE key_hash = ?", [hashOf(key)]);
  return row || null;
}

/** What the server holding `key` needs to run on its workspace, or null for an unknown key. Notes how it is doing. */
async function assignmentFor(key, { running, problem } = {}) {
  const row = await byKey(key);
  if (!row) return null;
  reports.set(row.id, {
    seenAt: new Date().toISOString(),
    running: typeof running === "string" ? running : null,
    problem: typeof problem === "string" ? problem.slice(0, 300) : "",
  });
  const workspace = workspaces.find(row.workspace_id);
  if (!workspace) throw new WorkspaceError("Its workspace doesn't exist any more.", 409);
  if (workspace.error) throw new WorkspaceError(workspace.error, 503);
  return {
    app: row.name,
    workspace: { id: workspace.id, name: workspace.name },
    database: workspace.connection,
    tls: db.tls,
    accountPepper: workspace.accountPepper,
    // Where its workflows answer, from this admin's address.
    studioPath: workspace.isDefault ? "" : `ws/${workspace.id}/`,
  };
}

/** Whether `key` belongs to an app of the current workspace, for a workflow its server calls. */
async function mayRun(workflowId, key) {
  if (!SERVER_WORKFLOWS.has(workflowId)) return false;
  return (await byKey(key))?.workspace_id === context.current().id;
}

module.exports = { setupProblem, list, create, update, replaceKey, remove, requireUnused, assignmentFor, mayRun };
