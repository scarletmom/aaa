// The Import CSV step: turns CSV text or a list of items into the CSV the admin's own importers read, so a
// scheduled run checks duplicates exactly like Import CSV on the Content, Shorts and Terabox videos pages.
const { writeCsv, splitCsv } = require("./site/csv");

const TARGETS = {
  content: { label: "Content", importer: () => require("./site/postImport") },
  shorts: { label: "Shorts", importer: () => require("./site/shortsImport") },
  terabox: { label: "Terabox videos", importer: () => require("./site/teraboxImport") },
};

const EXPRESSION = /\{\{[\s\S]+?\}\}/;
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function valueAt(item, path) {
  if (Object.hasOwn(item, path)) return item[path];
  return path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), item);
}

function objectsFromCsv(text) {
  const [header = [], ...records] = splitCsv(text);
  const names = header.map((name) => name.trim());
  return records.map((cells) => Object.fromEntries(names.map((name, index) => [name, cells[index] ?? ""])));
}

/** The data as a list of objects, and whether row numbers should be reported as CSV rows or item numbers. */
function recordsOf(data, columns) {
  if (typeof data === "string") {
    if (!data.trim()) return { objects: [], fromText: true };
    return columns.length ? { objects: objectsFromCsv(data), fromText: true } : { csv: data, fromText: true };
  }
  if (Array.isArray(data)) {
    const bad = data.findIndex((item) => !isPlainObject(item));
    if (bad >= 0) throw new Error(`Item ${bad + 1} of Data is ${data[bad] === null ? "null" : typeof data[bad]}, not an object with fields`);
    return { objects: data, fromText: false };
  }
  if (isPlainObject(data)) return { objects: [data], fromText: false };
  throw new Error("Data must be CSV text or a list of items, e.g. {{ $json.body.items }}");
}

// Mapped columns come first, so they win over a field of the item that the importer would also accept.
function toCsv(objects, columns, valueFor) {
  const header = columns.map((column) => column.key);
  const seen = new Set(header);
  for (const object of objects)
    for (const key of Object.keys(object)) {
      if (seen.has(key)) continue;
      seen.add(key);
      header.push(key);
    }
  const records = objects.map((object) => [
    ...columns.map((column) => valueFor(column, object)),
    ...header.slice(columns.length).map((key) => object[key]),
  ]);
  return writeCsv(header, records);
}

function describeSkips(skipped) {
  const reasons = new Map();
  for (const { reason } of skipped) {
    const kind = /already (exists|used)/.test(reason) ? "already saved" : /earlier in the file/.test(reason) ? "repeated in the data" : "invalid";
    reasons.set(kind, (reasons.get(kind) || 0) + 1);
  }
  return [...reasons].map(([kind, count]) => `${count} ${kind}`).join(", ");
}

/**
 * `columns` rows are { key: the target's column, value: a field name or path of each item, or an expression
 * that `evaluate(value, row)` works out with $row }.
 */
async function importRows({ target, data, source, uploadThumbnails, columns, evaluate, logs }) {
  const spec = TARGETS[target];
  if (!spec) throw new Error(`Unknown target "${target}"`);
  const mapped = (columns || [])
    .map((row) => ({ key: String(row?.key ?? "").trim(), value: row?.value ?? "" }))
    .filter((row) => row.key);
  const valueFor = (column, object) => {
    const value = column.value;
    if (typeof value === "string" && EXPRESSION.test(value)) return evaluate(value, object);
    return String(value).trim() ? valueAt(object, String(value).trim()) : "";
  };

  const { csv: text, objects, fromText } = recordsOf(data, mapped);
  const csv = text ?? (objects.length ? toCsv(objects, mapped, valueFor) : "");
  if (!csv) {
    logs.push("Nothing to import: the data has no rows.");
    return { target, added: 0, skipped: [], raced: 0, items: [] };
  }

  let result;
  try {
    result = await spec.importer().importCsv(csv, { source: String(source ?? ""), uploadThumbnails: Boolean(uploadThumbnails) });
  } catch (err) {
    if (err.errors) throw new Error(Object.values(err.errors).join(" "));
    throw err;
  }

  const skipped = fromText ? result.skipped : result.skipped.map(({ row, reason }) => ({ item: row - 1, reason }));
  logs.push(`${spec.label}: added ${result.added}, skipped ${skipped.length}${skipped.length ? ` (${describeSkips(skipped)})` : ""}.`);
  if (result.thumbnails) logs.push(`Uploading ${result.thumbnails} thumbnail(s) in the background; each short keeps its original link until its upload finishes.`);
  if (result.raced) logs.push(`${result.raced} row(s) were saved by someone else while importing, so they were left out.`);
  return { target, added: result.added, skipped, raced: result.raced, items: decorate(target, result.items, source) };
}

function decorate(target, items, source) {
  if (target === "shorts") return items.map((item) => ({ ...item, source: String(source ?? "").trim() }));
  if (target !== "content") return items;
  const { siteUrl } = require("./site/inputs");
  const base = siteUrl();
  return items.map((item) => ({ ...item, viewUrl: base ? `${base}/r/${encodeURIComponent(item.postTag)}` : "" }));
}

module.exports = { importRows, TARGETS };
