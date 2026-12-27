// Loads a MySQL backup made by db-backup-cloudflare into the PostgreSQL database in DATABASE_URL.
//   npm run db:import -- ~/Downloads/mydb_2026-12-20_23-50.sql.gz.gpg            into a new database
//   npm run db:import -- ~/Downloads/mydb_2026-12-20_23-50.sql.gz.gpg --replace  deletes what the database holds first
//   npm run db:import -- ~/Downloads/mydb_2026-12-20_23-50.sql.gz.gpg --skip-terabox  leaves out Terabox videos
//   npm run db:fill-numbers -- ~/Downloads/mydb_2026-12-20_23-50.sql.gz.gpg      only fills in missing account numbers
// Decrypted .sql.gz and .sql files work too. The passphrase is asked for, or read from BACKUP_PASSPHRASE.
// Everything happens in one transaction, so a failed import changes nothing.
const crypto = require("node:crypto");
const fs = require("node:fs");
const readline = require("node:readline");
const zlib = require("node:zlib");
const { spawn } = require("node:child_process");
const { pipeline, Writable } = require("node:stream");
const { config } = require("../lib/config");
const { getPool, close } = require("../lib/db");
const { SCHEMA, TABLES } = require("../lib/schema");
const { migrate } = require("../lib/migrations");
const { isAccountNumber, keyFor, newPublicId } = require("../lib/accounts");

const BATCH_ROWS = 1000;
// The schema and the server fill these on a new database, so rows here don't mean it is in use.
const FILLED_BY_DEFAULT = new Set(["pro_plans", "server_settings", "schema_migrations"]);
const TERABOX_TABLES = new Set(["terabox_videos", "terabox_video_views"]);
// Columns that older versions of the apps had and no longer use.
const DROPPED_COLUMNS = { accounts: ["token_version"] };
// Backups from before account numbers were stored as keys hold them in account_number.
const RENAMED_COLUMNS = { accounts: { account_number: "account_key" }, pro_checkouts: { account_number: "account_key" } };

function parseArgs(argv) {
  const files = argv.filter((arg) => !arg.startsWith("--"));
  const unknown = argv.find((arg) => arg.startsWith("--") && !["--replace", "--numbers-only", "--skip-terabox"].includes(arg));
  if (unknown) throw new Error(`Unknown option ${unknown}`);
  if (files.length !== 1) throw new Error("Give one backup file, e.g. npm run db:import -- backup.sql.gz.gpg");
  if (!fs.existsSync(files[0])) throw new Error(`There is no file ${files[0]}`);
  return {
    file: files[0],
    replace: argv.includes("--replace"),
    numbersOnly: argv.includes("--numbers-only"),
    leftOut: argv.includes("--skip-terabox") ? TERABOX_TABLES : new Set(),
  };
}

function askPassphrase() {
  if (process.env.BACKUP_PASSPHRASE) return Promise.resolve(process.env.BACKUP_PASSPHRASE);
  if (!process.stdin.isTTY) throw new Error("Set BACKUP_PASSPHRASE to the backup's passphrase");
  process.stdout.write("Backup passphrase: ");
  const silent = new Writable({ write: (chunk, encoding, done) => done() });
  const prompt = readline.createInterface({ input: process.stdin, output: silent, terminal: true });
  return new Promise((resolve) => {
    prompt.question("", (answer) => {
      prompt.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

function decrypt(file, passphrase) {
  const gpg = spawn("gpg", ["--batch", "--quiet", "--no-tty", "--pinentry-mode", "loopback", "--passphrase-fd", "3", "--decrypt", file], {
    stdio: ["ignore", "pipe", "pipe", "pipe"],
  });
  gpg.stdio[3].on("error", () => {});
  gpg.stdio[3].end(`${passphrase}\n`);
  let problem = "";
  gpg.stderr.on("data", (chunk) => (problem += chunk));
  const finished = new Promise((resolve) => {
    gpg.on("error", (err) => resolve(err.code === "ENOENT" ? "gpg isn't installed (macOS: brew install gnupg)" : err.message));
    gpg.on("close", (code) => resolve(code === 0 ? "" : `gpg couldn't decrypt the file: ${problem.trim() || `exit ${code}`}`));
  });
  return { stream: gpg.stdout, finished };
}

/** The dump's text in chunks. Ends with an error if decrypting failed at any point, even after some output. */
async function* textOf(file) {
  const encrypted = file.endsWith(".gpg");
  const source = encrypted ? decrypt(file, await askPassphrase()) : { stream: fs.createReadStream(file), finished: Promise.resolve("") };
  const zipped = file.replace(/\.gpg$/, "").endsWith(".gz");
  const stream = zipped ? pipeline(source.stream, zlib.createGunzip(), () => {}) : source.stream;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let failure = null;
  try {
    for await (const chunk of stream) yield decoder.decode(chunk, { stream: true });
    yield decoder.decode();
  } catch (err) {
    failure = err;
  }
  const problem = await source.finished;
  if (problem) throw new Error(problem);
  if (failure) throw failure;
}

// Not node:readline, which also breaks lines at U+2028 and U+2029, and those can be inside a value.
async function* linesOf(file) {
  let rest = [];
  for await (const text of textOf(file)) {
    const parts = text.split("\n");
    rest.push(parts[0]);
    for (const part of parts.slice(1)) {
      yield rest.join("");
      rest = [part];
    }
  }
  yield rest.join("");
}

const ESCAPES = { 0: "\0", b: "\b", n: "\n", r: "\r", t: "\t", Z: "\x1a" };

/** Each row of an INSERT's VALUES list, from `at`: strings, null, Buffers for 0x… and numbers as text. */
function* rowsOf(sql, at) {
  let i = at;
  const fail = () => {
    throw new Error(i < sql.length ? `Unexpected text in the backup: ${sql.slice(i, i + 40)}` : "The backup is cut off before its end");
  };

  function string() {
    let text = "";
    let from = (i += 1);
    for (; i < sql.length; i += 1) {
      const char = sql[i];
      if (char === "\\") {
        text += sql.slice(from, i) + (ESCAPES[sql[i + 1]] ?? sql[i + 1]);
        i += 1;
        from = i + 1;
      } else if (char === "'") {
        if (sql[i + 1] !== "'") {
          text += sql.slice(from, i);
          i += 1;
          return text;
        }
        text += sql.slice(from, i + 1);
        i += 1;
        from = i + 1;
      }
    }
    return fail();
  }

  function value() {
    if (sql[i] === "'") return string();
    const token = /[^,()'\s]+/y;
    token.lastIndex = i;
    const text = token.exec(sql)?.[0];
    if (!text) return fail();
    if (text === "NULL") i += 4;
    else if (/^0x([0-9a-f]{2})*$/i.test(text)) i += text.length;
    else if (/^-?[\d.]+(e[-+]?\d+)?$/i.test(text)) i += text.length;
    else return fail();
    if (text === "NULL") return null;
    return /^0x/i.test(text) ? Buffer.from(text.slice(2), "hex") : text;
  }

  for (;;) {
    if (sql[i] !== "(") fail();
    const row = [];
    do {
      i += 1;
      row.push(value());
    } while (sql[i] === ",");
    if (sql[i] !== ")") fail();
    yield row;
    i += 1;
    if (sql[i] === ";") return;
    if (sql[i] !== ",") fail();
    i += 1;
  }
}

/** Walks the dump, handing over each table's columns and then its rows. */
async function readDump(file, { onTable, onRow }) {
  const tables = new Map();
  let creating = null;
  let complete = false;
  for await (const line of linesOf(file)) {
    if (creating) {
      const column = /^\s+`([^`]+)`/.exec(line);
      if (column) creating.columns.push(column[1]);
      else if (line.startsWith(")")) {
        creating.nextId = Number(/ AUTO_INCREMENT=(\d+)/.exec(line)?.[1]) || 1;
        onTable(creating);
        creating = null;
      }
      continue;
    }
    const create = /^CREATE TABLE `([^`]+)` \(/.exec(line);
    if (create) {
      if (tables.has(create[1])) throw new Error("This file holds more than one database. Import a backup of just one.");
      creating = { name: create[1], columns: [] };
      tables.set(create[1], creating);
      continue;
    }
    const insert = /^INSERT INTO `([^`]+)` (?:\(([^)]*)\) )?VALUES\s*/.exec(line);
    if (insert) {
      const columns = insert[2] ? insert[2].split(",").map((name) => name.trim().replaceAll("`", "")) : tables.get(insert[1])?.columns;
      if (!columns) throw new Error(`The backup has rows for ${insert[1]} but not its columns`);
      for (const row of rowsOf(line, insert[0].length)) await onRow(insert[1], columns, row);
      continue;
    }
    if (line.startsWith("-- PostgreSQL database dump")) {
      throw new Error("This is already a PostgreSQL backup. Restore it with: gpg -d FILE | gunzip | psql DATABASE_URL");
    }
    if (line.startsWith("-- Dump completed")) complete = true;
  }
  if (!tables.size) throw new Error("This isn't a MySQL backup: it has no tables");
  if (!complete) throw new Error("The backup is cut off before its end");
}

const CONVERTERS = {
  boolean: (value) => value !== "0",
  bytea: (value) => (Buffer.isBuffer(value) ? value : Buffer.from(value, "utf8")),
  // mysqldump writes TIMESTAMP in UTC, and the apps always saved DATETIME in UTC.
  "timestamp with time zone": (value) => `${value}+00`,
};

async function targetColumns(tx) {
  const { rows } = await tx.query(
    "SELECT table_name, column_name, data_type, is_identity FROM information_schema.columns WHERE table_schema = current_schema()"
  );
  const columns = new Map(TABLES.map((table) => [table, new Map()]));
  for (const row of rows) columns.get(row.table_name)?.set(row.column_name, { type: row.data_type, identity: row.is_identity === "YES" });
  return columns;
}

async function countOf(tx, table) {
  const { rows } = await tx.query(`SELECT COUNT(*) AS count FROM ${table}`);
  return rows[0].count;
}

async function clearTarget(tx, replace) {
  const used = [];
  for (const table of TABLES) {
    const count = FILLED_BY_DEFAULT.has(table) ? 0 : await countOf(tx, table);
    if (count) used.push(`${table} (${count})`);
  }
  if (used.length && !replace) {
    throw new Error(`The database already has rows in ${used.join(", ")}. Add --replace to delete them and load the backup instead.`);
  }
  // Made afresh, as migrations may have changed the tables since; the backup loads into the original ones.
  await tx.query(`DROP TABLE ${TABLES.join(", ")}`);
  await tx.query(SCHEMA);
  await tx.query("DELETE FROM pro_plans");
}

/** Which backup column goes where in `table`; a column the apps don't know stops the import rather than losing data. */
function planFor(table, columns, target) {
  const names = columns.map((column) => RENAMED_COLUMNS[table]?.[column] ?? column);
  const kept = [];
  names.forEach((name, index) => {
    if (DROPPED_COLUMNS[table]?.includes(name)) return;
    if (!target.has(name)) throw new Error(`${table}.${name} is in the backup but not in the new schema (lib/schema.js)`);
    kept.push({ name, index, convert: CONVERTERS[target.get(name).type] ?? ((value) => value) });
  });
  return kept;
}

const isPlainNumber = (value) => String(value).includes("-");

function requirePepper() {
  if (!config.accountPepper) throw new Error("This backup holds plain account numbers. Set ACCOUNT_PEPPER, the server's own value, to import it.");
}

// The old public_id was a plain hash of the number, so it is replaced as well.
function keyAccountNumber(row, names) {
  const at = names.indexOf("account_key");
  if (at === -1 || !isPlainNumber(row[at])) return;
  requirePepper();
  row[at] = keyFor(row[at]);
  const publicId = names.indexOf("public_id");
  if (publicId !== -1) row[publicId] = newPublicId();
}

/** Stores `numbers` on the accounts they still log in to. A number replaced since matches no key, so it is left out. */
async function fillNumbers(tx, numbers) {
  let filled = 0;
  for (let at = 0; at < numbers.length; at += BATCH_ROWS) {
    const batch = numbers.slice(at, at + BATCH_ROWS).map((number) => number.toLowerCase());
    const { rowCount } = await tx.query(
      `UPDATE accounts SET account_number = given.number FROM unnest(?::text[], ?::text[]) AS given (key, number)
        WHERE accounts.account_key = given.key AND accounts.account_number IS DISTINCT FROM given.number`,
      [batch.map(keyFor), batch]
    );
    filled += rowCount;
  }
  return filled;
}

// A keyed database may still have a copy of the table from before, e.g. accounts_backup_20261123.
const ACCOUNTS_TABLE = /^accounts(_backup\w*)?$/;

async function numbersIn(file) {
  const numbers = [];
  await readDump(file, {
    onTable() {},
    onRow(table, columns, row) {
      const number = ACCOUNTS_TABLE.test(table) ? row[columns.indexOf("account_number")] : null;
      if (isAccountNumber(number)) numbers.push(number);
    },
  });
  return [...new Set(numbers)];
}

async function fillOnly(file) {
  requirePepper();
  const numbers = await numbersIn(file);
  if (!numbers.length) throw new Error("This backup has no plain account numbers, in accounts or a copy of it. Use one from before they were stored as keys.");
  const { filled, missing } = await getPool().transaction(async (tx) => {
    await migrate(tx);
    if (!(await pepperMatches(tx))) throw new Error("ACCOUNT_PEPPER isn't the one this database's accounts are keyed with");
    const filled = await fillNumbers(tx, numbers);
    const { rows } = await tx.query("SELECT COUNT(*) AS count FROM accounts WHERE account_number IS NULL");
    return { filled, missing: rows[0].count };
  });
  console.log(`The backup has ${numbers.length} account numbers. Filled in ${filled}; ${missing} accounts still have none.`);
}

async function load(tx, file, leftOut) {
  const target = await targetColumns(tx);
  const loaded = new Map();
  const skipped = new Map();
  const nextIds = new Map();
  const plans = new Map();
  const numbers = [];
  let batch = { table: "", names: [], rows: [] };

  async function flush() {
    if (batch.rows.length) await tx.query(`INSERT INTO ${batch.table} (${batch.names.join(", ")}) VALUES ?`, [batch.rows]);
    batch.rows = [];
  }

  await readDump(file, {
    onTable({ name, nextId }) {
      // Set for left-out tables too, so new rows don't take ids the old ones use, in case those are loaded later.
      if (target.has(name)) nextIds.set(name, nextId);
      if (!target.has(name) || leftOut.has(name)) return skipped.set(name, 0);
      loaded.set(name, 0);
    },
    async onRow(table, columns, source) {
      if (skipped.has(table)) return skipped.set(table, skipped.get(table) + 1);
      if (source.length !== columns.length) throw new Error(`A row of ${table} has ${source.length} values for ${columns.length} columns`);
      if (!plans.has(table)) plans.set(table, planFor(table, columns, target.get(table)));
      const plan = plans.get(table);
      if (batch.table !== table) {
        await flush();
        batch = { table, names: plan.map(({ name }) => name), rows: [] };
      }
      const row = plan.map(({ index, convert }) => (source[index] === null ? null : convert(source[index])));
      const number = table === "accounts" ? row[batch.names.indexOf("account_key")] : null;
      if (isAccountNumber(number)) numbers.push(number);
      keyAccountNumber(row, batch.names);
      batch.rows.push(row);
      loaded.set(table, loaded.get(table) + 1);
      if (batch.rows.length >= BATCH_ROWS) await flush();
    },
  });
  await flush();

  for (const [table, expected] of loaded) {
    const count = await countOf(tx, table);
    if (count !== expected) throw new Error(`${table} ended up with ${count} rows instead of ${expected}`);
  }
  for (const [table, nextId] of nextIds) {
    if (!target.get(table).get("id")?.identity) continue;
    await tx.query(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), GREATEST(?::bigint, (SELECT MAX(id) + 1 FROM ${table})), false)`, [nextId]);
  }
  return { loaded, skipped, numbers };
}

async function pepperMatches(tx) {
  const { rows } = await tx.query("SELECT value FROM server_settings WHERE name = 'account_pepper_check'");
  return !rows.length || !config.accountPepper || rows[0].value === crypto.createHmac("sha256", config.accountPepper).update("account pepper check").digest("hex");
}

async function main() {
  const { file, replace, numbersOnly, leftOut } = parseArgs(process.argv.slice(2));
  if (!config.database.configured) throw new Error("DATABASE_URL isn't set");
  if (numbersOnly) return fillOnly(file);
  const { loaded, skipped, updates, workspaces, pepperOk } = await getPool().transaction(async (tx) => {
    await tx.query(SCHEMA);
    await clearTarget(tx, replace);
    // The dump lists tables by name, so a row can come before the one it refers to.
    await tx.query("SET CONSTRAINTS ALL DEFERRED");
    const result = await load(tx, file, leftOut);
    await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
    // Backups from before posts could be in several categories only have each one's main category.
    await tx.query(
      `INSERT INTO resource_categories (post_tag, category_id, position)
       SELECT post_tag, category_id, 0 FROM resources WHERE category_id IS NOT NULL ON CONFLICT DO NOTHING`
    );
    // Everything changed since the backup was made. Also puts the default plans back when it is from before pro_plans.
    const updates = await migrate(tx);
    await fillNumbers(tx, result.numbers);
    return { ...result, updates, workspaces: await countOf(tx, "studio_workspaces"), pepperOk: await pepperMatches(tx) };
  });

  for (const [table, count] of loaded) console.log(`  ${String(count).padStart(8)}  ${table}`);
  for (const [table, count] of skipped) console.log(`  ${String(count).padStart(8)}  ${table}: skipped, ${leftOut.has(table) ? "left out with --skip-terabox" : "no app here uses it"}`);
  if (updates.length) console.log(`\nUpdated to the current version: ${updates.join(", ")}`);
  console.log("\nImported. Restart the server and the admin if they are running.");
  if (workspaces) console.log("Workspaces still point at their MySQL databases: enter each one's PostgreSQL URL on the admin's Workspaces page.");
  if (!pepperOk) console.log("ACCOUNT_PEPPER isn't the one this backup's accounts are keyed with. Set the original value, or the server won't start.");
}

main()
  .catch((err) => {
    console.error(`Import failed, nothing was changed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(close);
