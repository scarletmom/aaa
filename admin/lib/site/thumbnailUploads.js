const store = require("../store");
const reels = require("../reels");
const { runWorkflow } = require("../engine");
const { responseValue } = require("../nodes");
const { loadFile } = require("../files");
const thumbnailSizes = require("./thumbnailSizes");
const context = require("../context");

// Imported thumbnails are re-hosted through the same "Upload thumbnail" workflow Reel to post uses.
const WORKFLOW_ID = reels.STEPS.thumbnail.id;
const CONCURRENCY = 3;
// An unwired or broken workflow fails every upload; stop instead of trying thousands of them.
const MAX_FAILURES_IN_A_ROW = 10;

async function upload(thumbnail, mode) {
  const workflow = store.get(WORKFLOW_ID);
  if (!workflow) throw new Error(`The “${reels.STEPS.thumbnail.name}” workflow doesn't exist yet. Run npm run workflows:setup.`);
  const { buffer, mimeType, fileName } = await loadFile(thumbnail, { timeoutMs: 20000 });
  if (!mimeType.startsWith("image/")) throw new Error(`${thumbnail} isn't an image (${mimeType})`);

  const image = { data: buffer.toString("base64"), mimeType, fileName, size: buffer.length };
  const execution = await runWorkflow(workflow, { image }, { mode });
  if (execution.status !== "success") {
    store.record(execution);
    throw new Error(`${execution.error?.nodeName ? `${execution.error.nodeName}: ` : ""}${execution.error?.message || "the upload failed"}`);
  }
  const { full, small } = thumbnailSizes.urlsOf(responseValue(execution.response));
  if (!full) throw new Error("The upload workflow finished but returned no image URL. Its Output step must return { url }.");
  await thumbnailSizes.rememberQuietly(full, small);
  return full;
}

/**
 * A background queue that uploads imported thumbnails to our image host and hands each hosted URL
 * to `replaceThumbnail(id, original, hosted)`. Progress lives in memory, so a restart drops what hasn't started.
 * Each workspace has its own queue, and its jobs run in that workspace.
 */
function createThumbnailUploads({ name, replaceThumbnail }) {
  const queueOf = () => context.current().local(`thumbnailUploads:${name}`, () => createQueue({ name, replaceThumbnail }));
  return { enqueue: (items) => queueOf().enqueue(items), status: () => queueOf().status() };
}

function createQueue({ name, replaceThumbnail }) {
  const queue = [];
  const progress = { queued: 0, uploaded: 0, failed: 0, lastError: "", stopped: false };
  let running = 0;
  let failuresInARow = 0;

  function pump() {
    while (running < CONCURRENCY && queue.length) {
      const job = queue.shift();
      running += 1;
      upload(job.thumbnail, `${name}-import`)
        .then((hosted) => replaceThumbnail(job.id, job.thumbnail, hosted))
        .then(() => {
          progress.uploaded += 1;
          failuresInARow = 0;
        })
        .catch((err) => {
          progress.failed += 1;
          progress.lastError = err.message;
          console.error(`${name} thumbnail ${job.id}: ${err.message}`);
          if (++failuresInARow >= MAX_FAILURES_IN_A_ROW) {
            progress.failed += queue.length;
            queue.length = 0;
            progress.stopped = true;
          }
        })
        .finally(() => {
          running -= 1;
          pump();
        });
    }
  }

  /** Queues `{ id, thumbnail }` jobs; each row keeps its original URL until its upload succeeds. */
  function enqueue(items) {
    const jobs = items.filter((item) => item.thumbnail);
    if (!jobs.length) return 0;
    if (!running && !queue.length) Object.assign(progress, { queued: 0, uploaded: 0, failed: 0, lastError: "", stopped: false });
    failuresInARow = 0;
    progress.stopped = false;
    queue.push(...jobs);
    progress.queued += jobs.length;
    pump();
    return jobs.length;
  }

  const status = () => ({ ...progress, pending: queue.length + running });

  return { enqueue, status };
}

module.exports = { createThumbnailUploads, uploadThumbnail: upload };
