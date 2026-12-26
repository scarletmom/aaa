// Searches with a picture: the admin's "Photo Search · Find videos" workflow gets it in two sizes, and what it answers is
// saved. A result's link stays on the server: the page only gets the ids to ask for it to be played (resultPlayer.js).
const crypto = require("node:crypto");
const sharp = require("sharp");
const { config } = require("./config");
const { getPool } = require("./db");
const { FinderError, runWorkflow } = require("./studio");

const WORKFLOW_ID = "photo-search";
// The workflow's input fields, with the longest side of each copy in pixels.
const SIZES = { image: 1000, imageSmall: 300 };
const MAX_PIXELS = 50_000_000;
const MAX_RESULTS = 50;

async function copyOf(picture, size) {
  const data = await sharp(picture, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize(size, size, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#fff" })
    .jpeg({ quality: 90 })
    .toBuffer();
  return { data: data.toString("base64"), mimeType: "image/jpeg", fileName: `photo-${size}.jpg`, size: data.length };
}

async function copiesOf(picture) {
  if (!Buffer.isBuffer(picture) || !picture.length) throw new FinderError("Choose a picture to search with.", 400, "no_picture");
  try {
    const copies = await Promise.all(Object.entries(SIZES).map(async ([field, size]) => [field, await copyOf(picture, size)]));
    return Object.fromEntries(copies);
  } catch {
    throw new FinderError("That picture couldn't be read. Try a JPG or PNG.", 422, "bad_picture");
  }
}

// JSONB refuses NUL characters and halves of a surrogate pair.
const text = (value, max) =>
  (typeof value === "string" || typeof value === "number" ? String(value) : "").replaceAll("\0", "").trim().slice(0, max).toWellFormed();

function link(value) {
  const url = text(value, 2000);
  return /^https?:\/\//i.test(url) && URL.canParse(url) ? url : "";
}

/** A percentage from 0-1, 0-100, or text like "87.5%"; null when there is none. */
function percent(value) {
  const number = typeof value === "number" ? value : Number.parseFloat(text(value, 20));
  if (!Number.isFinite(number)) return null;
  const scaled = String(value).includes("%") || number > 1 ? number : number * 100;
  return Math.round(Math.min(Math.max(scaled, 0), 100) * 10) / 10;
}

/** Whether something shown next to a result would give its link away. */
const reveals = (value, url) => /https?:\/\//i.test(value) || value.includes(url.replace(/^https?:\/\//i, ""));

/** The workflow's own ids where they can be used: each is different within a search and none gives a link away. */
function withIds(results) {
  const taken = new Set();
  return results.map((result) => {
    let id = reveals(result.id, result.url) ? "" : result.id;
    for (let number = taken.size + 1; !id || taken.has(id); number += 1) id = `r${number}`;
    taken.add(id);
    return { ...result, id };
  });
}

/** The workflow's answer as clean results, best first. */
function resultsOf(answer) {
  if (!Array.isArray(answer)) throw new Error(`${WORKFLOW_ID} must return an array of results`);
  const results = answer
    .map((item) => ({
      id: text(item?.id, 200),
      type: text(item?.type, 40),
      url: link(item?.url),
      thumbnail: link(item?.thumbnail),
      title: text(item?.title, 300),
      similarity: percent(item?.similarity),
    }))
    .filter((item) => item.url)
    .map((item) => ({
      ...item,
      thumbnail: item.thumbnail === item.url ? "" : item.thumbnail,
      title: reveals(item.title, item.url) ? "" : item.title,
    }));
  // Nothing found is an empty array. Items without a link mean the workflow isn't wired, or its fields have other names.
  if (answer.length && !results.length) throw new Error(`${WORKFLOW_ID} returned ${answer.length} item(s), none with a url`);
  return withIds(results.sort((a, b) => (b.similarity ?? -1) - (a.similarity ?? -1)).slice(0, MAX_RESULTS));
}

async function save(results, { searcher, kind }) {
  const id = crypto.randomBytes(18).toString("base64url");
  await getPool().query("INSERT INTO photo_searches (id, searcher, kind, results) VALUES (?, ?, ?, ?::jsonb)", [
    id,
    searcher,
    kind,
    JSON.stringify(results),
  ]);
  return id;
}

/** Searches with an encoded picture for `searcher`. `kind` is "photo" or "frame". Resolves to `{ matches }`, without links. */
async function search(picture, { searcher, kind }) {
  const { url: studio, photoSearchKey } = config.studio;
  if (!studio || !photoSearchKey) throw new FinderError("Searching isn't set up yet. Please come back soon.", 503, "not_set_up");
  const input = await copiesOf(picture);
  let results;
  try {
    results = resultsOf(await runWorkflow(WORKFLOW_ID, photoSearchKey, input));
  } catch (err) {
    console.error(`photo search: ${err.message}`);
    throw new FinderError("Something went wrong while searching. Please try again in a moment.", 502, "search_failed");
  }
  const searchId = await save(results, { searcher, kind });
  return { matches: results.map(({ url, ...shown }) => ({ ...shown, searchId })) };
}

/** One saved result with its link, or null. Only whoever made the search knows its id. */
async function find(searchId, resultId) {
  const { rows } = await getPool().query("SELECT results FROM photo_searches WHERE id = ?", [searchId]);
  return rows[0]?.results.find((result) => result.id === resultId) ?? null;
}

module.exports = { search, find };
