const { InputError, trim } = require("./inputs");

const MAX_ROWS = 10000;
const MAX_VIEWS = 4294967295;
// Dates outside this range are taken as typing mistakes.
const MIN_CREATED = Date.UTC(1970, 0, 2);
const MAX_CREATED = Date.UTC(2038, 0, 19);

// Spreadsheets paste as tab-separated text; some locales export CSV with semicolons.
function delimiterOf(text) {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  if (firstLine.includes("\t")) return "\t";
  const count = (c) => firstLine.split(c).length;
  return count(";") > count(",") ? ";" : ",";
}

// RFC 4180: a quoted field may hold the delimiter, line breaks, and "" for a quote.
function parseRecords(text, delimiter) {
  const records = [];
  let record = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      record.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else field += c;
  }
  if (field || record.length) records.push([...record, field]);
  return records;
}

const withArticle = (word) => `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}`;

function columnsOf(firstRecord, { fields, headerNames, required }) {
  const names = firstRecord.map((cell) => cell.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  const columns = {};
  for (const field of fields) {
    const index = names.findIndex((name) => headerNames[field].includes(name));
    if (index >= 0) columns[field] = index;
  }
  if (!Object.keys(columns).length) return null;
  const missing = required.filter((field) => columns[field] === undefined);
  if (missing.length) {
    throw new InputError({ csv: `The header row needs ${missing.map((f) => withArticle(headerNames[f][0])).join(" and ")} column.` });
  }
  return columns;
}

/**
 * Splits CSV (or tab-separated) text into data rows. The header row is optional; without one the
 * columns are read in the order of `fields`. Returns each row's cells with its 1-based line number,
 * and `cell(cells, field, max)` to read a trimmed value.
 */
function readCsv(csv, { fields, headerNames, required, noun }) {
  const text = String(csv).replace(/^﻿/, "");
  if (!text.trim()) throw new InputError({ csv: "Paste CSV text or choose a CSV file." });

  const records = parseRecords(text, delimiterOf(text));
  const header = columnsOf(records[0], { fields, headerNames, required });
  const columns = header || Object.fromEntries(fields.map((field, index) => [field, index]));

  const rows = records
    .map((cells, index) => ({ cells, row: index + 1 }))
    .slice(header ? 1 : 0)
    .filter(({ cells }) => cells.some((c) => c.trim()));
  if (!rows.length) throw new InputError({ csv: `The CSV has no ${noun} rows.` });
  if (rows.length > MAX_ROWS) throw new InputError({ csv: `Import up to ${MAX_ROWS.toLocaleString("en-US")} rows at a time.` });

  const cell = (cells, field, max) => (columns[field] === undefined ? "" : trim(cells[columns[field]], max));
  return { rows, cell };
}

/** A whole number, with or without thousands separators ("12,345", "12 345"); 0 when blank, null when unreadable. */
function parseViews(raw) {
  if (!raw) return 0;
  const digits = raw.replace(/[\s,]/g, "");
  if (!/^\d+$/.test(digits)) return null;
  const views = Number(digits);
  return views <= MAX_VIEWS ? views : null;
}

const DATE_TIME = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i;

/**
 * Unix seconds or milliseconds, or YYYY-MM-DD with an optional time (UTC unless it carries an offset).
 * Returns null when blank, false when unreadable.
 */
function parseCreatedAt(raw) {
  if (!raw) return null;
  let time;
  if (/^\d+$/.test(raw)) time = raw.length > 11 ? Number(raw) : Number(raw) * 1000;
  else {
    const match = DATE_TIME.exec(raw);
    if (!match) return false;
    const [, year, month, day, hour = "0", minute = "0", second = "0", ms = "0", zone] = match;
    const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms.padEnd(3, "0")));
    if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== Number(day) || hour > 23) return false;
    time = date.getTime();
    if (zone && zone.toUpperCase() !== "Z") {
      const [, sign, hours, minutes] = /^([+-])(\d{2}):?(\d{2})$/.exec(zone);
      time -= (sign === "-" ? -1 : 1) * (hours * 60 + Number(minutes)) * 60000;
    }
  }
  return time >= MIN_CREATED && time <= MAX_CREATED ? new Date(time) : false;
}

function quoteCell(value) {
  const text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Comma-separated text with a header row, readable by readCsv. Objects and arrays become JSON. */
function writeCsv(header, records) {
  return [header, ...records].map((record) => record.map(quoteCell).join(",")).join("\n");
}

/** The records of CSV or tab-separated text, the first one being the header row if there is one. */
const splitCsv = (text) => parseRecords(String(text).replace(/^\uFEFF/, ""), delimiterOf(String(text)));

module.exports = { readCsv, writeCsv, splitCsv, parseViews, parseCreatedAt };
