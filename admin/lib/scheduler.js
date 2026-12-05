// Runs active workflows at the daily times set on their Input step, in every workspace.
// A time is still run up to CATCH_UP_MINUTES late, so a restart or a busy server doesn't skip it.
const store = require("./store");
const workspaces = require("./workspaces");
const { runWorkflow, inputNode } = require("./engine");

const TICK_MS = 30 * 1000;
const MINUTE_MS = 60 * 1000;
const CATCH_UP_MINUTES = 10;
const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

function scheduleOf(workflow) {
  const params = inputNode(workflow)?.params || {};
  const times = String(params.schedule ?? "")
    .split(/[\s,;]+/)
    .filter(Boolean);
  return { times, timeZone: String(params.timezone ?? "").trim() || "UTC" };
}

function zoneProblem(timeZone) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return null;
  } catch {
    return `Time zone "${timeZone}" isn't known. Use a name like Asia/Kathmandu or UTC.`;
  }
}

/** A message when the Input step's schedule can't be run, else null. */
function scheduleProblem(workflow) {
  const { times, timeZone } = scheduleOf(workflow);
  if (!times.length) return null;
  const bad = times.find((time) => !TIME.test(time));
  if (bad) return `"${bad}" under Run every day at isn't a time like 09:00 or 22:30.`;
  return zoneProblem(timeZone);
}

const normalTime = (time) => {
  const [, hours, minutes] = TIME.exec(time);
  return `${hours.padStart(2, "0")}:${minutes}`;
};

function localMinute(instant, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(instant)
      .map((part) => [part.type, part.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/**
 * The latest scheduled minute in the catch-up window that hasn't run yet, as "YYYY-MM-DD HH:MM" local time.
 * A time from before the workflow was last saved is left alone, so saving at 09:05 doesn't run the 09:00 slot.
 */
function dueSlot(workflow, now, fired) {
  if (scheduleProblem(workflow)) return null;
  const { times, timeZone } = scheduleOf(workflow);
  if (!times.length) return null;
  const wanted = new Set(times.map(normalTime));
  const savedMinute = Math.floor(Date.parse(workflow.updatedAt) / MINUTE_MS) * MINUTE_MS || 0;
  const thisMinute = Math.floor(now / MINUTE_MS) * MINUTE_MS;
  for (let back = 0; back < CATCH_UP_MINUTES; back += 1) {
    const instant = thisMinute - back * MINUTE_MS;
    if (instant < savedMinute) break;
    const { date, time } = localMinute(instant, timeZone);
    const slot = `${date} ${time}`;
    if (wanted.has(time) && !fired.has(slot)) return slot;
  }
  return null;
}

const state = { timer: null, fired: new Map(), running: new Set(), openErrors: new Map() };

function firedFor(key) {
  if (!state.fired.has(key)) state.fired.set(key, new Set());
  return state.fired.get(key);
}

function remember(fired, slot) {
  fired.add(slot);
  // Only the catch-up window matters; a few days of slots is plenty.
  if (fired.size > 50) fired.delete(fired.values().next().value);
}

async function runScheduled(workspace, workflow, slot) {
  const key = `${workspace.id}:${workflow.id}`;
  const fired = firedFor(key);
  remember(fired, slot);
  if (state.running.has(key)) {
    console.warn(`[schedule] ${workspace.name} / ${workflow.name}: skipped ${slot}, the previous run is still going`);
    return;
  }
  state.running.add(key);
  try {
    const execution = store.record(await runWorkflow(workflow, {}, { mode: "schedule" }));
    const outcome = execution.status === "success" ? "done" : `failed at ${execution.error?.nodeName || "a step"}: ${execution.error?.message}`;
    console.log(`[schedule] ${workspace.name} / ${workflow.name} (${slot}) ${outcome}`);
  } finally {
    state.running.delete(key);
  }
}

async function tickWorkspace(workspace, now) {
  if (workspace.error) return;
  try {
    await workspaces.ready(workspace);
    state.openErrors.delete(workspace.id);
  } catch (err) {
    if (state.openErrors.get(workspace.id) !== err.message) console.error(`[schedule] Can't open ${workspace.name}: ${err.message}`);
    state.openErrors.set(workspace.id, err.message);
    return;
  }
  await workspace.run(async () => {
    for (const workflow of store.list()) {
      if (!workflow.active) continue;
      const slot = dueSlot(workflow, now, firedFor(`${workspace.id}:${workflow.id}`));
      if (!slot) continue;
      runScheduled(workspace, workflow, slot).catch((err) => console.error(`[schedule] ${workflow.name}: ${err.message}`));
    }
  });
}

function tick() {
  const now = Date.now();
  for (const workspace of workspaces.all()) {
    tickWorkspace(workspace, now).catch((err) => console.error(`[schedule] ${workspace.name}: ${err.message}`));
  }
}

function start() {
  if (state.timer) return;
  tick();
  state.timer = setInterval(tick, TICK_MS);
}

module.exports = { start, scheduleProblem, scheduleOf, dueSlot };
