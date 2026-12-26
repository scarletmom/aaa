// Starts the server (npm start, npm run dev). With APP_KEY set, the admin's Settings → Apps decides which workspace it
// runs on: the database, account pepper and search workflows come from there, and a change there moves it over.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: sleep } = require("node:timers/promises");
const { parseEnv } = require("node:util");

const ENV_FILE = path.join(__dirname, ".env");
const settings = { ...(fs.existsSync(ENV_FILE) ? parseEnv(fs.readFileSync(ENV_FILE, "utf8")) : {}), ...process.env };
const APP_KEY = String(settings.APP_KEY || "").trim();
const PORT = Number(settings.PORT) || 3000;

const POLL_MS = 15 * 1000;
// Right after a start, until the admin has heard whether it worked.
const SETTLING_POLL_MS = 2 * 1000;
const SETTLING_MS = 40 * 1000;
const RETRY_MS = 5 * 1000;
const RESTART_AFTER_CRASH_MS = 10 * 1000;
// An admin on a free host can take a minute to wake up.
const ASK_TIMEOUT_MS = 75 * 1000;
const STOP_TIMEOUT_MS = 15 * 1000;

const serverArgs = [...(fs.existsSync(ENV_FILE) ? [`--env-file=${ENV_FILE}`] : []), ...(process.argv.includes("--watch") ? ["--watch"] : []), "server.js"];

function runFromEnv() {
  if (!process.argv.includes("--watch")) {
    if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
    require("./server.js");
    return;
  }
  const server = spawn(process.execPath, serverArgs, { cwd: __dirname, stdio: "inherit" });
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => server.kill(signal));
  server.on("exit", (code) => process.exit(code ?? 0));
}

/** The admin's own address: STUDIO_URL without the /ws/<id>/ it has when it names a workspace itself. */
function adminUrl() {
  let url;
  try {
    url = new URL(String(settings.STUDIO_URL || "").trim().replace(/\/ws\/[^/]+\/?$/, "/"));
  } catch {
    throw new Error("APP_KEY needs STUDIO_URL, the admin's address.");
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\]|[^.]+)$/.test(url.hostname);
  if (settings.NODE_ENV === "production" && url.protocol !== "https:" && !local) throw new Error("STUDIO_URL must start with https://: the database's address comes from it.");
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url;
}

// A value set here wins over the same one in .env, an empty one too.
const environmentFor = (admin, { database, tls, accountPepper, studioPath }) => ({
  ...process.env,
  DATABASE_URL: database.url || "",
  POSTGRES_HOST: database.host || "",
  POSTGRES_PORT: String(database.port || ""),
  POSTGRES_USER: database.user || "",
  POSTGRES_PASSWORD: database.password || "",
  POSTGRES_DATABASE: database.database || "",
  POSTGRES_CA_CERT: tls.caCert || "",
  POSTGRES_SSL: tls.disableSsl ? "false" : "",
  // Without one from the admin, the server's own stays; accounts.start() refuses a wrong one.
  ...(accountPepper && { ACCOUNT_PEPPER: accountPepper }),
  STUDIO_URL: new URL(studioPath, admin).href,
  REEL_DOWNLOAD_API_KEY: APP_KEY,
  PHOTO_SEARCH_API_KEY: APP_KEY,
});

async function runFromAdmin() {
  const admin = adminUrl();
  let server = null;
  // The admin's last answer, as text, so any difference in it counts as a change.
  let current = "";
  let startedAt = 0;
  let crashedAt = 0;
  let problem = "";
  let said = "";

  const say = (message) => {
    if (message !== said) console.log(`workspace:   ${message}`);
    said = message;
  };

  const healthy = () => fetch(`http://127.0.0.1:${PORT}/healthz`, { signal: AbortSignal.timeout(3000) }).then((res) => res.ok, () => false);

  async function ask() {
    const running = server && (await healthy());
    const response = await fetch(new URL("app-config", admin), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${APP_KEY}` },
      body: JSON.stringify({ running: running ? JSON.parse(current).workspace.id : null, problem: running ? "" : problem }),
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
    }).catch(() => {
      throw new Error(`can't reach the admin at ${admin.origin}`);
    });
    if (response.status === 401) throw new Error("the admin doesn't know this APP_KEY. Make a new one under Settings → Apps");
    const answer = await response.json().catch(() => null);
    if (!response.ok || !answer?.workspace) throw new Error(answer?.error || `the admin answered HTTP ${response.status}`);
    return answer;
  }

  function start() {
    problem = "";
    startedAt = Date.now();
    const started = spawn(process.execPath, serverArgs, { cwd: __dirname, env: environmentFor(admin, JSON.parse(current)), stdio: ["inherit", "inherit", "pipe"] });
    server = started;
    started.stderr.on("data", (chunk) => {
      process.stderr.write(chunk);
      problem = /(?:Startup failed|Error): (.+)/.exec(chunk)?.[1] ?? problem;
    });
    started.on("exit", () => {
      if (server !== started) return;
      server = null;
      crashedAt = Date.now();
    });
  }

  async function stop() {
    const stopping = server;
    server = null;
    if (!stopping) return;
    const gone = once(stopping, "exit");
    stopping.kill("SIGTERM");
    const timer = setTimeout(() => stopping.kill("SIGKILL"), STOP_TIMEOUT_MS);
    await gone;
    clearTimeout(timer);
  }

  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => stop().finally(() => process.exit(0)));

  for (;;) {
    try {
      const answer = await ask();
      const text = JSON.stringify(answer);
      if (text !== current) {
        await stop();
        current = text;
        say(`${answer.workspace.name} (as ${answer.app}, from the admin's Apps page)`);
        start();
      }
    } catch (err) {
      // Never another database than the one picked: what runs keeps running, and what doesn't waits.
      say(`${err.message}; ${server ? "staying on the current one" : "trying again"}`);
    }
    if (!server && current && Date.now() - crashedAt > RESTART_AFTER_CRASH_MS) start();
    await sleep(!server ? RETRY_MS : Date.now() - startedAt < SETTLING_MS ? SETTLING_POLL_MS : POLL_MS);
  }
}

if (APP_KEY) {
  runFromAdmin().catch((err) => {
    console.error(`Startup failed: ${err.message}`);
    process.exit(1);
  });
} else runFromEnv();
