// Video Search. An Instagram link goes through the admin's "Reel · Download video" workflow, and a photo of that post or a
// frame of its video is then searched with like any photo.
const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { config } = require("./config");
const photoSearch = require("./photoSearch");
const { FinderError, runWorkflow } = require("./studio");

const KEEP_MS = 30 * 60 * 1000;
const MAX_KEPT = 1000;
// Changing the frame is free, but not endless.
const MAX_FRAMES = 30;
const HOSTS = new Set(["instagram.com", "instagr.am"]);
const POST_PATH = /^\/(?:[\w.]+\/)?(?:share\/)?(?:reels?|p|tv)\/([\w-]+)/;
const VIDEO_FILE = /\.(mp4|m4v|mov|webm)$/i;
const IMAGE_FILE = /\.(jpe?g|png|webp|avif|heic)$/i;
// Not SVG: opened on its own, it could run a script on this server's address.
const IMAGE_TYPE = /^image\/(jpeg|png|webp|gif|avif|heic)\b/i;
const MAX_MEDIA = 20;
const BROWSER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

/** `{ url, key }` for a link to one Instagram reel or post, or null. `key` is what the admin saves the reel under. */
function reelOf(value) {
  if (typeof value !== "string" || value.length > 2000) return null;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !HOSTS.has(url.hostname.toLowerCase().replace(/^(www|m)\./, ""))) return null;
  const match = POST_PATH.exec(url.pathname);
  return match ? { url: `https://www.instagram.com${match[0]}/`, key: `instagram:${match[1]}` } : null;
}

const isHttp = (value) => typeof value === "string" && /^https?:\/\//i.test(value.trim());

const pathOf = (url) => (URL.canParse(url) ? new URL(url).pathname : "");
const isVideo = (item, url) => Boolean(item.videoUrl) || (item.type ? /video|reel|clip/i.test(String(item.type)) : VIDEO_FILE.test(pathOf(url)));

function mediaItem(item) {
  const url = item?.videoUrl ?? item?.url ?? item?.imageUrl;
  if (!isHttp(url)) return null;
  const thumbnail = [item.thumbnailUrl, item.thumbnail].find(isHttp);
  return { type: isVideo(item, url) ? "video" : "image", source: url.trim(), thumbnail: thumbnail ? thumbnail.trim() : "" };
}

/** The videos and photos in the workflow's answer, in any shape the admin's Reel to post page accepts. */
function mediaOf(result) {
  for (const media of [result?.media, result?.url, result?.body?.media, result?.result]) {
    if (!media || typeof media !== "object") continue;
    const items = (Array.isArray(media.items) ? media.items : [media]).map(mediaItem).filter(Boolean);
    if (items.length) return items.slice(0, MAX_MEDIA);
  }
  if (Array.isArray(result?.items)) return result.items.map(mediaItem).filter(Boolean).slice(0, MAX_MEDIA);
  // Workflows from before posts with photos answer with only the video's address.
  const bare = [result?.url, result?.mp4, result?.videoUrl, result?.video].find(isHttp);
  if (bare) return [{ type: IMAGE_FILE.test(pathOf(bare.trim())) ? "image" : "video", source: bare.trim(), thumbnail: "" }];
  return [mediaItem(result)].filter(Boolean);
}

async function download(url) {
  const { url: studio, reelDownloadKey } = config.studio;
  if (!studio || !reelDownloadKey) throw new FinderError("Video Search isn't set up yet. Try Photo Search for now.", 503, "not_set_up");
  return runWorkflow("reel-download", reelDownloadKey, { url });
}

const clips = new Map();

function keep(clip) {
  const now = Date.now();
  if (clips.size >= MAX_KEPT) for (const [id, item] of clips) if (item.expiresAt <= now) clips.delete(id);
  if (clips.size >= MAX_KEPT) clips.delete(clips.keys().next().value);
  const id = crypto.randomBytes(18).toString("base64url");
  clips.set(id, { ...clip, frames: 0, expiresAt: now + KEEP_MS });
  return id;
}

function clipOf(id) {
  const clip = typeof id === "string" ? clips.get(id) : undefined;
  if (!clip) return null;
  if (clip.expiresAt > Date.now()) return clip;
  clips.delete(id);
  return null;
}

/** Gets what's in a reel or post and keeps it for `visitor`. Resolves to `{ id, media }`. */
async function loadClip(reel, visitor) {
  let result;
  try {
    result = await download(reel.url);
  } catch (err) {
    if (err instanceof FinderError) throw err;
    console.error(`video search ${reel.key}: ${err.message}`);
    throw new FinderError("That post couldn't be loaded. It may be private or removed. Check the link and try again.", 502, "clip_failed");
  }
  const media = mediaOf(result);
  if (!media.length) throw new FinderError("No video or photo was found in that post. Take a screenshot and use Photo Search.", 422, "no_media");
  return { id: keep({ media, visitor }), media };
}

const PASSED_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"];

/** Streams an item of a kept clip through this server: the browser can only copy pictures from a host that allows it (CORS). */
async function streamClip(req, res) {
  const clip = clipOf(req.params.id);
  if (!clip) return res.status(404).json({ error: "This clip has expired. Load the link again." });
  const item = clip.media[Number(req.params.index)];
  const source = req.params.thumbnail ? item?.thumbnail : item?.source;
  if (!source) return res.status(404).json({ error: "This post has nothing there." });
  const isPicture = Boolean(req.params.thumbnail) || item.type === "image";
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  try {
    const upstream = await fetch(source, {
      headers: { "User-Agent": BROWSER_AGENT, Accept: "*/*", ...(req.headers.range ? { Range: req.headers.range } : {}) },
      signal: controller.signal,
    });
    if (!upstream.ok || !upstream.body || (isPicture && !IMAGE_TYPE.test(upstream.headers.get("content-type") || ""))) {
      await upstream.body?.cancel();
      return res.status(502).json({ error: "It didn't load. Load the link again." });
    }
    const encoded = upstream.headers.has("content-encoding");
    res.status(upstream.status);
    for (const name of PASSED_HEADERS) {
      const value = upstream.headers.get(name);
      if (value && !(encoded && name === "content-length")) res.set(name, value);
    }
    res.set("Cache-Control", "private, max-age=600");
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch (err) {
    if (controller.signal.aborted) return;
    console.error(`clip stream: ${err.message}`);
    if (res.headersSent) res.destroy();
    else res.status(502).json({ error: "It didn't load. Load the link again." });
  }
}

/** Searches with a frame of a kept clip. */
async function searchFrame(clipId, visitor, image, searcher) {
  const clip = clipOf(clipId);
  if (!clip || clip.visitor !== visitor) throw new FinderError("This clip has expired. Load the link again.", 404, "clip_expired");
  if (clip.frames >= MAX_FRAMES) throw new FinderError("That's a lot of frames from one video. Load another link to go on.", 429, "too_many_frames");
  clip.frames += 1;
  return photoSearch.search(image, { searcher, kind: "frame" });
}

module.exports = { FinderError, reelOf, mediaOf, loadClip, streamClip, searchFrame };
