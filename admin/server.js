const path = require("node:path");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const express = require("express");
const store = require("./lib/store");
const {
  runWorkflow,
  runSingleStep,
  needsPreviousItems,
  StepUnavailable,
  inputNode,
  inputSettings,
  configure: configureEngine,
} = require("./lib/engine");
const { publicTypes, responseValue } = require("./lib/nodes");
const { seedWorkflows } = require("./lib/seed");
const siteRoutes = require("./lib/site/routes");
const { run, forgetCache, resolveUrl } = require("./lib/resolver");
const storage = require("./lib/storage");
const { usedFor, usageOf, isTool, deliveryProblems } = require("./lib/usage");
const { MAX_FILE_BYTES, mimeFromName } = require("./lib/files");
const reels = require("./lib/reels");
const terabox = require("./lib/terabox");
const photoSearch = require("./lib/photoSearch");
const reelDrafts = require("./lib/reelDrafts");
const siteDb = require("./lib/site/db");
const payments = require("./lib/site/payments");
const thumbnailSizes = require("./lib/site/thumbnailSizes");
const variables = require("./lib/variables");
const context = require("./lib/context");
const apps = require("./lib/apps");
const workspaces = require("./lib/workspaces");
const scheduler = require("./lib/scheduler");
const apiKeys = require("./lib/apiKeys");
const workflowTransfer = require("./lib/workflowTransfer");

const lockReason = (id) => reels.lockReason(id) || terabox.lockReason(id) || photoSearch.lockReason(id);

const PORT = Number(process.env.PORT) || 5678;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const API_TOKEN = process.env.API_TOKEN || "";
const WORKSPACE_HEADER = "x-workspace";
const SESSION_COOKIE = "linkproxy_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;

if (!ADMIN_PASSWORD) {
  console.error(
    "ADMIN_PASSWORD is not set. Add it to .env (see .env.example) so the editor and API are protected.",
  );
  process.exit(1);
}

// Derived from the password, so changing ADMIN_PASSWORD signs everyone out.
const SESSION_KEY = crypto
  .createHash("sha256")
  .update(`linkproxy-session:${ADMIN_PASSWORD}`)
  .digest();

const app = express();
app.disable("x-powered-by");
// Dodo signs the raw body, so this path is read before the JSON parser below can.
app.use(["/pro/webhook", "/ws/:workspace/pro/webhook"], express.raw({ type: "*/*", limit: "256kb" }));
// Room for a tool run's image fields sent as base64, each up to the 15 MB file limit.
app.use(express.json({ limit: "80mb" }));
app.use(express.urlencoded({ extended: false }));

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function sign(value) {
  return crypto
    .createHmac("sha256", SESSION_KEY)
    .update(value)
    .digest("base64url");
}

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name)
      return decodeURIComponent(part.slice(index + 1).trim());
  }
  return "";
}

function hasSession(req) {
  const [expires, signature] = readCookie(req, SESSION_COOKIE).split(".");
  return (
    Boolean(expires && signature) &&
    Number(expires) > Date.now() &&
    safeEqual(signature, sign(expires))
  );
}

function setSessionCookie(req, res, value, maxAgeMs) {
  const secure = req.secure || req.headers["x-forwarded-proto"] === "https";
  res.cookie(SESSION_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: maxAgeMs,
  });
}

const loginFailures = new Map();

function tooManyFailures(ip) {
  const entry = loginFailures.get(ip);
  if (entry && entry.resetAt < Date.now()) loginFailures.delete(ip);
  return (loginFailures.get(ip)?.count || 0) >= MAX_LOGIN_FAILURES;
}

function noteFailure(ip) {
  const entry = loginFailures.get(ip) || {
    count: 0,
    resetAt: Date.now() + LOGIN_WINDOW_MS,
  };
  entry.count += 1;
  loginFailures.set(ip, entry);
}

function requireAdmin(req, res, next) {
  if (hasSession(req)) return next();
  res.status(401).json({ error: "Sign in required" });
}

function requestToken(req) {
  const bearer = String(req.headers.authorization || "").replace(
    /^Bearer\s+/i,
    "",
  );
  return req.headers["x-api-key"] || bearer;
}

function requireToken(req, res, next) {
  if (!API_TOKEN) return next();
  const token = requestToken(req);
  if (token && safeEqual(token, API_TOKEN)) return next();
  res.status(401).json({ error: "Invalid or missing API token" });
}

// Nodes in run order from the Input node, for the list view's route preview.
function chain(workflow) {
  const nodes = new Map((workflow.nodes || []).map((node) => [node.id, node]));
  const next = new Map(
    (workflow.connections || []).map(({ from, to }) => [from, to]),
  );
  const ordered = [];
  for (
    let node = inputNode(workflow);
    node && !ordered.includes(node);
    node = nodes.get(next.get(node.id))
  )
    ordered.push(node);
  return ordered;
}

function sendResponse(res, execution, errorStatus = 500) {
  if (execution.status !== "success") {
    return res.status(errorStatus).json({
      error: execution.error?.message,
      node: execution.error?.nodeName,
      executionId: execution.id,
    });
  }
  const out = execution.response;
  if (out.mode === "redirect") return res.redirect(out.status || 302, out.url);
  if (out.mode === "text")
    return res
      .status(out.status || 200)
      .type("text/plain")
      .send(out.body);
  return res.status(out.status || 200).json(out.body);
}

// ---- editor + management API ----

app.get("/healthz", (req, res) =>
  res.json({ ok: true, workflows: store.workflowCount() }),
);

// Names the tab's workspace only once signed in, so the sign-in page doesn't reveal the list.
function sessionInfo(req, authenticated) {
  const workspace = (authenticated && workspaces.find(req.get(WORKSPACE_HEADER))) || context.defaultWorkspace;
  return { authenticated, site: workspace.name, workspace: workspace.id };
}

app.get("/api/auth/session", (req, res) => res.json(sessionInfo(req, hasSession(req))));

app.post("/api/auth/login", (req, res) => {
  if (tooManyFailures(req.ip))
    return res
      .status(429)
      .json({ error: "Too many attempts. Try again in a few minutes." });
  if (!safeEqual(String(req.body?.password || ""), ADMIN_PASSWORD)) {
    noteFailure(req.ip);
    return res.status(401).json({ error: "Wrong password" });
  }
  loginFailures.delete(req.ip);
  const expires = String(Date.now() + SESSION_TTL_MS);
  setSessionCookie(req, res, `${expires}.${sign(expires)}`, SESSION_TTL_MS);
  res.json(sessionInfo(req, true));
});

app.post("/api/auth/logout", (req, res) => {
  setSessionCookie(req, res, "", 0);
  res.json({ authenticated: false });
});

app.use("/api", requireAdmin);

// ---- Workspaces (kept outside any one workspace, so a broken one can still be fixed or left) ----

const workspaceRoute = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof workspaces.WorkspaceError) return res.status(err.status).json({ error: err.message });
    next(err);
  }
};

app.get("/api/workspaces", (req, res) =>
  res.json({ workspaces: workspaces.list(), setupProblem: workspaces.setupProblem() }),
);

app.post("/api/workspaces", workspaceRoute(async (req, res) => {
  res.status(201).json(await workspaces.create(req.body || {}));
}));

app.put("/api/workspaces/:id", workspaceRoute(async (req, res) => {
  res.json(await workspaces.update(req.params.id, req.body || {}));
}));

app.delete("/api/workspaces/:id", workspaceRoute(async (req, res) => {
  await apps.requireUnused(req.params.id);
  res.json({ removed: await workspaces.remove(req.params.id) });
}));

// ---- Apps: which workspace each site's server uses ----

app.get("/api/apps", workspaceRoute(async (req, res) => {
  res.json({ apps: await apps.list(), workspaces: workspaces.list(), setupProblem: apps.setupProblem() });
}));

app.post("/api/apps", workspaceRoute(async (req, res) => {
  res.status(201).json(await apps.create(req.body || {}));
}));

app.put("/api/apps/:id", workspaceRoute(async (req, res) => {
  res.json(await apps.update(req.params.id, req.body || {}));
}));

app.post("/api/apps/:id/key", workspaceRoute(async (req, res) => {
  res.set("Cache-Control", "no-store").json(await apps.replaceKey(req.params.id));
}));

app.delete("/api/apps/:id", workspaceRoute(async (req, res) => {
  res.json({ removed: await apps.remove(req.params.id) });
}));

app.use("/api", workspaces.scope((req) => req.get(WORKSPACE_HEADER)));
app.use("/api", siteRoutes);
app.get("/api/node-types", (req, res) => res.json(publicTypes()));
app.get("/api/workflows", async (req, res, next) => {
  let exposed;
  try {
    exposed = await apiKeys.exposedIds();
  } catch (err) {
    return next(err);
  }
  const lastRuns = new Map();
  for (const execution of store.listExecutions())
    if (!lastRuns.has(execution.workflowId))
      lastRuns.set(execution.workflowId, execution);
  res.json(
    store.list().map((workflow) => {
      const { id, name, slug, active, createdAt, updatedAt } = workflow;
      const lockedBy = lockReason(id);
      const usage = usageOf(workflow);
      const { matchType, matchValue } = inputSettings(workflow);
      const run = lastRuns.get(id);
      return {
        id,
        name,
        slug,
        active,
        usage,
        tool: isTool(workflow),
        api: exposed.has(id),
        createdAt,
        updatedAt,
        lockedBy,
        match:
          matchType === "none" ? null : { type: matchType, value: matchValue },
        steps: chain(workflow).map((node) => ({
          type: node.type,
          name: node.name,
        })),
        lastRun: run
          ? {
              status: run.status,
              startedAt: run.startedAt,
              durationMs: run.durationMs,
            }
          : null,
      };
    }),
  );
});
// A delivery workflow also runs on the server, whose engine can't run pipeline-only steps.
function deliveryError(workflow) {
  if (!usedFor(workflow, "delivery")) return null;
  const problems = deliveryProblems(workflow);
  return problems.length
    ? `Delivery workflows can't use pipeline-only steps: ${problems.join(", ")}. Remove them, or untick Delivery under Use for.`
    : null;
}

// `id` is null for a workflow that isn't saved yet.
const saveProblem = (id, workflow) =>
  deliveryError(workflow) ||
  scheduler.scheduleProblem(workflow) ||
  reels.saveProblem(id, workflow) ||
  terabox.saveProblem(id, workflow) ||
  photoSearch.saveProblem(id, workflow);

const transferRoute = (fn) => async (req, res, next) => {
  try {
    res.json(await fn(req.body || {}));
  } catch (err) {
    if (err instanceof workflowTransfer.TransferError) return res.status(400).json({ error: err.message });
    next(err);
  }
};

app.post("/api/workflows/export", transferRoute(({ ids }) => workflowTransfer.exportFile(Array.isArray(ids) ? ids : [])));
app.post("/api/workflows/import/preview", transferRoute(({ data }) => workflowTransfer.preview(data, { problemOf: saveProblem })));
app.post("/api/workflows/import", transferRoute(({ data, picked, replace }) =>
  workflowTransfer.importFile(data, { picked, replace: replace === true, problemOf: saveProblem, onReplaced: forgetCache }),
));

app.post("/api/workflows", async (req, res, next) => {
  const invalid = saveProblem(null, req.body || {});
  if (invalid) return res.status(400).json({ error: invalid });
  try {
    res.status(201).json(await store.save(req.body || {}));
  } catch (err) {
    next(err);
  }
});

app.get("/api/workflows/:id", (req, res) => {
  const workflow = store.get(req.params.id);
  return workflow
    ? res.json({ ...workflow, lockedBy: lockReason(workflow.id) })
    : res.status(404).json({ error: "Not found" });
});

app.put("/api/workflows/:id", async (req, res, next) => {
  if (!store.get(req.params.id))
    return res.status(404).json({ error: "Not found" });
  const invalid = saveProblem(req.params.id, req.body || {});
  if (invalid) return res.status(400).json({ error: invalid });
  forgetCache(req.params.id);
  try {
    res.json(await store.save(req.body || {}, req.params.id));
  } catch (err) {
    next(err);
  }
});

app.delete("/api/workflows/:id", async (req, res, next) => {
  const lockedBy = lockReason(req.params.id);
  if (lockedBy)
    return res
      .status(409)
      .json({
        error: `This workflow is used by ${lockedBy}, so it can't be deleted.`,
      });
  forgetCache(req.params.id);
  try {
    const deleted = await store.remove(req.params.id);
    await apiKeys.revoke(req.params.id);
    res.json({ deleted });
  } catch (err) {
    next(err);
  }
});

// ---- A workflow's API key (the workflow answers on /run/<id> while it has one) ----

const apiKeyRoute = (fn) => async (req, res, next) => {
  if (!store.get(req.params.id))
    return res.status(404).json({ error: "Not found" });
  try {
    const path = `${context.current().pathPrefix}/run/${req.params.id}`;
    res.set("Cache-Control", "no-store").json({ path, apiKey: await fn(req.params.id) });
  } catch (err) {
    next(err);
  }
};

app.get("/api/workflows/:id/api-key", apiKeyRoute(apiKeys.describe));
app.post("/api/workflows/:id/api-key", apiKeyRoute(apiKeys.issue));
app.delete("/api/workflows/:id/api-key", apiKeyRoute(async (id) => {
  await apiKeys.revoke(id);
  return null;
}));

// Shows whether ffmpeg and sharp actually run on this server, for debugging a host like Render.
app.get("/api/system/media-tools", async (req, res, next) => {
  try {
    const sharp = require("sharp");
    res.json({ ...(await require("./lib/ffmpeg").check()), sharp: { ok: true, libvips: sharp.versions.vips }, platform: `${process.platform}-${process.arch}`, node: process.version });
  } catch (err) {
    next(err);
  }
});

// ---- Variables ----

const isEnvName = (name) => name.startsWith("WF_") && process.env[name] !== undefined;

// Workflows that read $env.NAME, $env['NAME'] or $env["NAME"].
function workflowsUsing(name) {
  // Matched against JSON text, where the quotes in $env["NAME"] arrive escaped.
  const pattern = new RegExp(`\\$env(?:\\.${name}\\b|\\[\\s*\\\\?['"]${name}\\\\?['"]\\s*\\])`);
  return store
    .list()
    .filter((workflow) => pattern.test(JSON.stringify(workflow.nodes)))
    .map(({ id, name: workflowName }) => ({ id, name: workflowName }));
}

app.get("/api/variables", (req, res) => {
  const saved = variables.list();
  const inApp = new Set(saved.map((item) => item.name));
  res.json({
    configured: variables.configured(),
    items: saved.map((item) => ({
      ...item,
      overridesEnv: isEnvName(item.name),
      usedBy: workflowsUsing(item.name),
    })),
    fromEnv: Object.keys(process.env)
      .filter((name) => name.startsWith("WF_") && !inApp.has(name))
      .sort()
      .map((name) => ({ name, usedBy: workflowsUsing(name) })),
  });
});

async function saveVariable(res, name, value) {
  try {
    await variables.set(name, value);
    res.json({ saved: true });
  } catch (err) {
    if (err instanceof variables.VariableError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}

app.put("/api/variables/:name", async (req, res, next) => {
  saveVariable(res, req.params.name, req.body?.value).catch(next);
});

// Moves a WF_* value from the environment into the app, so it can be changed without a restart.
app.post("/api/variables/:name/import", async (req, res, next) => {
  const { name } = req.params;
  if (!isEnvName(name)) return res.status(404).json({ error: `${name} isn't a WF_ variable in the environment` });
  saveVariable(res, name, process.env[name]).catch(next);
});

app.delete("/api/variables/:name", async (req, res, next) => {
  try {
    res.json({ deleted: await variables.remove(req.params.name) });
  } catch (err) {
    next(err);
  }
});

// ---- Tools: Pipeline-only workflows run from the dashboard's Tools menu ----

function toolOf(workflow) {
  const fields = (inputNode(workflow)?.params?.fields || [])
    .map((field) => ({
      key: String(field.key || "").trim(),
      kind: ["image", "file"].includes(field.kind) ? field.kind : "text",
      default: field.value == null ? "" : String(field.value),
      required: Boolean(field.required),
    }))
    .filter((field) => field.key);
  return { id: workflow.id, name: workflow.name, fields, steps: chain(workflow).length, updatedAt: workflow.updatedAt };
}

const findTool = (id) => {
  const workflow = store.get(id);
  return workflow && isTool(workflow) ? workflow : null;
};

app.get("/api/tools", (req, res) => res.json(store.list().filter(isTool).map(toolOf)));

app.get("/api/tools/:id", (req, res) => {
  const workflow = findTool(req.params.id);
  if (!workflow) return res.status(404).json({ error: "This tool doesn't exist any more, or its workflow is no longer in Tools." });
  res.json(toolOf(workflow));
});

app.post("/api/tools/:id/run", async (req, res) => {
  const workflow = findTool(req.params.id);
  if (!workflow) return res.status(404).json({ error: "This tool doesn't exist any more, or its workflow is no longer in Tools." });
  const raw = req.body?.input;
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const execution = await runWorkflow(workflow, input, { mode: "tool" });
  const stored = store.record(execution);
  const nodes = new Map(workflow.nodes.map((node) => [node.id, node]));
  res.json({
    executionId: stored.id,
    status: stored.status,
    durationMs: stored.durationMs,
    error: stored.error ? { message: stored.error.message, node: stored.error.nodeName } : null,
    steps: stored.order.map((nodeId) => ({ name: nodes.get(nodeId)?.name || nodeId, type: nodes.get(nodeId)?.type, status: stored.nodes[nodeId]?.status })),
    // Redacted but not trimmed like History's copy, so long values such as a base64 image arrive whole.
    result: stored.status === "success" ? responseValue(variables.redact(execution).response) : null,
  });
});

// ---- Reel to post ----

app.get("/api/reels", async (req, res, next) => {
  try {
    let steps = reels.status(store);
    // `npm run reels:setup` writes straight to the database, so a running server picks those workflows up here.
    if (Object.values(steps).some((step) => !step.exists)) {
      await store.init();
      steps = reels.status(store);
    }
    res.json({ steps });
  } catch (err) {
    next(err);
  }
});

app.post("/api/reels/run/:step", async (req, res) => {
  const step = reels.STEPS[req.params.step];
  if (!step) return res.status(404).json({ error: "Unknown step" });
  const workflow = store.get(step.id);
  if (!workflow)
    return res.status(409).json({
      error: `The “${step.name}” workflow doesn't exist yet. Run npm run reels:setup.`,
      code: "not_setup",
    });
  const input = req.body?.input;
  // Recorded for History, but answered untrimmed so large fields like data URLs reach the page intact.
  const execution = await runWorkflow(
    workflow,
    input && typeof input === "object" && !Array.isArray(input) ? input : {},
    { mode: "reels" },
  );
  store.record(execution);
  if (execution.status !== "success")
    return res.status(502).json({
      error: execution.error?.message,
      node: execution.error?.nodeName,
      workflow: workflow.name,
      executionId: execution.id,
    });
  const result = responseValue(execution.response);
  if (step === reels.STEPS.thumbnail) {
    const { full, small } = thumbnailSizes.urlsOf(result);
    await thumbnailSizes.rememberQuietly(full, small);
  }
  res.json({ executionId: execution.id, result });
});

const PASSED_VIDEO_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"];

// Streams a video from another site through the admin, so the page can read its frames in the browser
// (a cross-origin video taints the canvas). Range requests pass through, so seeking works.
app.get("/api/reels/video", async (req, res) => {
  const url = String(req.query.url || "");
  if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: "url must be an http(s) URL" });
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  try {
    const upstream = await require("./lib/ffmpeg").fetchVideo(url, {
      headers: req.headers.range ? { Range: req.headers.range } : {},
      signal: controller.signal,
    });
    // The page reads this status to explain why it fell back to playing the video directly.
    if (!upstream.ok) {
      await upstream.body?.cancel();
      return res.status(502).json({ error: `${new URL(url).host} answered HTTP ${upstream.status} to the admin server`, upstreamStatus: upstream.status });
    }
    res.status(upstream.status);
    const decoded = Boolean(upstream.headers.get("content-encoding"));
    for (const name of PASSED_VIDEO_HEADERS) {
      if (decoded && name === "content-length") continue;
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    res.setHeader("Cache-Control", "private, max-age=600");
    if (!upstream.body) return res.end();
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch (err) {
    if (controller.signal.aborted) return;
    if (!res.headersSent) res.status(502).json({ error: err.message });
    else res.destroy();
  }
});

// Fetches an image from another site, so the page can read and re-encode it (cross-origin images taint the canvas).
app.get("/api/reels/image", async (req, res) => {
  const url = String(req.query.url || "");
  if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: "The link must start with http:// or https://" });
  try {
    const upstream = await require("./lib/ffmpeg").fetchVideo(url, { signal: AbortSignal.timeout(30000) });
    const host = new URL(url).host;
    if (!upstream.ok) {
      await upstream.body?.cancel();
      return res.status(502).json({ error: `${host} answered HTTP ${upstream.status} to the admin server` });
    }
    const type = String(upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!type.startsWith("image/")) {
      await upstream.body?.cancel();
      return res.status(422).json({ error: `That link isn't an image (${host} sent ${type || "no content type"})` });
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of upstream.body) {
      size += chunk.length;
      if (size > MAX_FILE_BYTES) return res.status(413).json({ error: `That image is over ${MAX_FILE_BYTES / 1048576} MB` });
      chunks.push(chunk);
    }
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", "private, max-age=600");
    res.end(Buffer.concat(chunks));
  } catch (err) {
    if (!res.headersSent) res.status(502).json({ error: err.message });
  }
});

app.post("/api/reels/frame", async (req, res) => {
  try {
    res.json(await reels.grabFrame(req.body?.video, req.body?.time));
  } catch (err) {
    res.status(422).json({ error: err.message });
  }
});

const draftRoute = (fn) => async (req, res, next) => {
  if (!siteDb.configured) return res.status(503).json({ error: "Saving reels needs the database. Set DATABASE_URL in .env.", code: "no_database" });
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof reelDrafts.DraftError) return res.status(err.status).json({ error: err.message });
    next(err);
  }
};

app.get("/api/reels/drafts", draftRoute(async (req, res) => {
  if (req.query.url) return res.json({ draft: await reelDrafts.findByUrl(req.query.url) });
  res.json({ drafts: await reelDrafts.recent() });
}));

app.post("/api/reels/drafts", draftRoute(async (req, res) => {
  res.json(await reelDrafts.start(String(req.body?.reelUrl || "").trim(), { media: req.body?.media, video: req.body?.video }));
}));

app.get("/api/reels/drafts/:id", draftRoute(async (req, res) => {
  const saved = await reelDrafts.get(req.params.id);
  return saved ? res.json(saved) : res.status(404).json({ error: "This reel is no longer saved" });
}));

app.put("/api/reels/drafts/:id", draftRoute(async (req, res) => {
  await reelDrafts.save(req.params.id, req.body?.draft);
  res.json({ ok: true });
}));

app.delete("/api/reels/drafts/:id", draftRoute(async (req, res) => {
  await reelDrafts.remove(req.params.id);
  res.json({ ok: true });
}));

// Runs the graph sent by the editor, saved or not, so edits can be tested before saving.
app.post("/api/execute", async (req, res) => {
  const { workflow, input } = req.body || {};
  if (!workflow || !Array.isArray(workflow.nodes))
    return res.status(400).json({ error: "workflow is required" });
  const execution = await runWorkflow(
    workflow,
    input && typeof input === "object" ? input : {},
    { mode: "manual" },
  );
  res.json(store.record(execution));
});

// Runs one step of the editor's graph on what its parent produced in an earlier run (`executionId`).
app.post("/api/execute-step", async (req, res, next) => {
  const { workflow, nodeId, executionId, input } = req.body || {};
  if (!workflow || !Array.isArray(workflow.nodes) || !nodeId)
    return res.status(400).json({ error: "workflow and nodeId are required" });

  const base = executionId ? store.getFullExecution(executionId) : null;
  if (base && workflow.id && base.workflowId && base.workflowId !== workflow.id)
    return res
      .status(400)
      .json({ error: "That run belongs to another workflow" });
  const node = workflow.nodes.find((candidate) => candidate.id === nodeId);
  if (executionId && !base && node?.type !== "input" && needsPreviousItems(node)) {
    return res.status(409).json({
      error:
        "The last run is no longer on the server. Run the whole workflow again.",
      code: "needs_run",
    });
  }

  try {
    const execution = await runSingleStep(
      workflow,
      nodeId,
      base,
      input && typeof input === "object" ? input : {},
    );
    res.json(store.trimStrings(store.record(execution)));
  } catch (err) {
    if (err instanceof StepUnavailable)
      return res.status(409).json({ error: err.message, code: "needs_run" });
    next(err);
  }
});

app.get("/api/workflows/:id/executions", (req, res) =>
  res.json(store.listExecutions(req.params.id)),
);
app.get("/api/executions", (req, res) => res.json(store.listExecutions()));
app.get("/api/executions/:id", (req, res) => {
  const execution = store.getExecution(req.params.id);
  return execution
    ? res.json(execution)
    : res.status(404).json({ error: "Not found" });
});

// ---- public endpoints ----

// Uploaded files become the same { data, mimeType, fileName, size } records HTTP Request produces.
async function multipartInput(req) {
  if (Number(req.headers["content-length"]) > MAX_FILE_BYTES * 2)
    throw Object.assign(new Error("Upload is too large"), { status: 413 });
  const request = new Request("http://upload.local/", {
    method: "POST",
    headers: { "content-type": req.headers["content-type"] },
    body: Readable.toWeb(req),
    duplex: "half",
  });
  const input = {};
  for (const [key, value] of await request.formData()) {
    if (typeof value === "string") {
      input[key] = value;
      continue;
    }
    if (value.size > MAX_FILE_BYTES)
      throw Object.assign(
        new Error(
          `${value.name} is over the ${MAX_FILE_BYTES / 1048576} MB limit`,
        ),
        { status: 413 },
      );
    const buffer = Buffer.from(await value.arrayBuffer());
    input[key] = {
      data: buffer.toString("base64"),
      mimeType:
        value.type || mimeFromName(value.name) || "application/octet-stream",
      fileName: value.name,
      size: buffer.length,
    };
  }
  return input;
}

async function requestInput(req) {
  const body = req.is("multipart/form-data") ? await multipartInput(req) : req.body;
  return {
    ...req.query,
    ...(body && typeof body === "object" && !Array.isArray(body) ? body : {}),
  };
}

// /hook, /run, /resolve, /pro/webhook and /media answer for the default workspace at the root and for another at /ws/<id>/….
const publicRoutes = express.Router();

publicRoutes.all("/hook/:slug", requireToken, async (req, res) => {
  const workflow = store.bySlug(req.params.slug);
  if (!workflow || !workflow.active)
    return res.status(404).json({ error: "No active workflow at this path" });
  let input;
  try {
    input = await requestInput(req);
  } catch (err) {
    return res
      .status(err.status || 400)
      .json({ error: `Couldn't read the upload: ${err.message}` });
  }
  sendResponse(res, await run(workflow, input, "webhook"));
});

// A workflow exposed as an API, called with its own key. Answers whether or not the workflow is Active.
publicRoutes.all("/run/:id", async (req, res, next) => {
  try {
    const workflow = store.get(req.params.id);
    // The same answer for an unknown workflow, so ids can't be probed.
    const key = requestToken(req);
    if (!workflow || !((await apiKeys.verify(workflow.id, key)) || (await apps.mayRun(workflow.id, key))))
      return res.status(401).json({ error: "Invalid or missing API key" });
    let input;
    try {
      input = await requestInput(req);
    } catch (err) {
      return res
        .status(err.status || 400)
        .json({ error: `Couldn't read the upload: ${err.message}` });
    }
    const execution = await run(workflow, input, "api");
    const badInput = execution.error?.nodeId === inputNode(workflow)?.id;
    sendResponse(res, execution, badInput ? 400 : 500);
  } catch (err) {
    next(err);
  }
});

// Signer replacement: picks the first active workflow whose Input node matches the URL.
publicRoutes.all("/resolve", requireToken, async (req, res) => {
  const input = {
    ...req.query,
    ...(req.body && typeof req.body === "object" ? req.body : {}),
  };
  const url = String(input.url || "");
  if (!/^https?:\/\//i.test(url))
    return res
      .status(400)
      .json({ error: "url must be an absolute http(s) URL" });

  const { workflowId, durationMs, failed, ...result } = await resolveUrl(
    url,
    input,
    "resolve",
  );
  if (!result.matched) return res.json(result);
  const { matched, workflow, executionId, error, node } = result;
  if (failed)
    return res
      .status(502)
      .json({ matched, workflow, executionId, error, node });
  res.json(result);
});

// Dodo's payment webhook, signed with DODO_WEBHOOK_SECRET.
publicRoutes.post("/pro/webhook", async (req, res) => {
  if (!payments.configured()) return res.status(503).json({ error: "Set DODO_API_KEY and DODO_WEBHOOK_SECRET first" });
  const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  if (!payments.verifyWebhook(req.headers, raw)) return res.sendStatus(401);
  try {
    await payments.handleWebhook(JSON.parse(raw));
    res.sendStatus(204);
  } catch (err) {
    // A 5xx makes Dodo retry the delivery later.
    console.error(`payment webhook: ${err.message}`);
    res.sendStatus(500);
  }
});

// Downloaded videos and frames, behind the same login as the editor.
publicRoutes.use("/media", requireAdmin, (req, res, next) =>
  context.current().local("mediaStatic", () => express.static(storage.mediaDir(), { index: false }))(req, res, next),
);

// A site's server asks which workspace it uses. The answer holds that database's address, so only the app's key gets it.
app.post("/app-config", workspaceRoute(async (req, res) => {
  const assignment = await apps.assignmentFor(requestToken(req), req.body || {});
  res.set("Cache-Control", "no-store");
  if (!assignment) return res.status(401).json({ error: "Unknown app key" });
  res.json(assignment);
}));

app.use("/ws/:workspace", workspaces.scope((req) => req.params.workspace), publicRoutes);
app.use("/", publicRoutes);

const WEB_DIR = path.join(__dirname, "web", "dist");
app.use("/", express.static(WEB_DIR, { index: false }));
app.get(/^\/(?!api\/|hook\/|run\/|resolve|media\/|ws\/|app-config$)/, (req, res) =>
  res.sendFile(
    path.join(WEB_DIR, "index.html"),
    (err) =>
      err &&
      res
        .status(503)
        .type("text/plain")
        .send("Editor is not built. Run npm run build."),
  ),
);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

configureEngine({
  loadWorkflow: (ref) => store.get(ref) || store.bySlug(ref),
  onExecution: (execution) => store.record(execution),
});

async function start() {
  await workspaces.ready(context.defaultWorkspace);
  await seedWorkflows(store);
  // Without the list only the default workspace opens; the rest of the dashboard keeps working.
  await workspaces.init().catch((err) => console.error(`Workspaces couldn't be loaded: ${err.message}`));
  scheduler.start();
  app.listen(PORT, () => {
    console.log(
      `linkproxy on http://localhost:${PORT} (workflows stored in ${context.defaultWorkspace.connection ? "postgres" : "files"})`,
    );
  });
}

start().catch((err) => {
  console.error(`Startup failed: ${err.message}`);
  process.exit(1);
});
