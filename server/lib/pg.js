// A small layer over node-postgres. server/lib/pg.js and admin/lib/site/pg.js are the same file: change both together.
const { Pool, types } = require("pg");

const DUPLICATE_KEY = "23505";

// BIGINT columns and COUNT(*) arrive as text by default; none here gets near the limit of a JS number.
const INT8 = 20;
const typeParsers = {
  getTypeParser: (oid, format) => (oid === INT8 && format !== "binary" ? Number : types.getTypeParser(oid, format)),
};

// PostgreSQL text can't hold a NUL character, which a crafted request could otherwise use to fail a query.
const clean = (value) => (typeof value === "string" ? value.replaceAll("\0", "") : value);
const isRowList = (value) => Array.isArray(value) && Array.isArray(value[0]);

/**
 * Numbers the `?` placeholders for PostgreSQL. A list of rows becomes `(…), (…)` for a many-row VALUES;
 * a flat array stays one value, for `= ANY(?)`.
 */
function numbered(sql, params) {
  const values = [];
  const add = (value) => `$${values.push(clean(value))}`;
  let next = 0;
  const text = sql.replace(/'[^']*'|\?/g, (token) => {
    if (token !== "?") return token;
    const value = params[next];
    next += 1;
    return isRowList(value) ? value.map((row) => `(${row.map(add).join(", ")})`).join(", ") : add(value);
  });
  if (next !== params.length) throw new Error(`The query has ${next} placeholders but ${params.length} values`);
  return { text, values };
}

const queryOn = (client) => async (sql, params = []) => client.query(params.length ? numbered(sql, params) : sql);

const SSL_PARAMS = ["sslmode", "ssl", "sslcert", "sslkey", "sslrootcert", "sslnegotiation", "channel_binding", "uselibpqcompat"];

/** Certificate text as is, with \n for line breaks, or base64 encoded. */
function parseCaCert(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (value.includes("BEGIN CERTIFICATE")) return value.replace(/\\n/g, "\n");
  return Buffer.from(value, "base64").toString("utf8");
}

function sslOptions(mode, { caCert, disableSsl }) {
  if (disableSsl || mode === "disable") return false;
  if (caCert) return { ca: caCert, rejectUnauthorized: true, minVersion: "TLSv1.2" };
  return { rejectUnauthorized: mode === "verify-ca" || mode === "verify-full", minVersion: "TLSv1.2" };
}

const isPostgresUrl = (url) => /^postgres(ql)?:\/\//i.test(String(url || "").trim());

// The URL's own SSL parameters would override the `ssl` option, so they are read here and taken out.
function connectionOptions({ url, ...fields }, tls) {
  if (!url) return { ...fields, ssl: sslOptions("", tls) };
  if (!isPostgresUrl(url)) throw new Error("The database URL must start with postgresql:// (MySQL is no longer supported)");
  const parsed = new URL(url);
  const mode = parsed.searchParams.get("sslmode");
  for (const name of SSL_PARAMS) parsed.searchParams.delete(name);
  return { connectionString: parsed.toString(), ssl: sslOptions(mode, tls) };
}

/**
 * A pool for `connection`: { url } or { host, port, user, password, database }. Its query(sql, params) resolves to
 * { rows, rowCount }, and transaction(work) runs work({ query }) and commits, or rolls back if it throws.
 */
function createPool(connection, { caCert = "", disableSsl = false, max = 5 } = {}) {
  const pool = new Pool({
    ...connectionOptions(connection, { caCert, disableSsl }),
    max,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 60000,
    keepAlive: true,
    types: typeParsers,
  });
  // Without a listener, the database closing an idle connection would stop the whole process.
  pool.on("error", (err) => console.error(`database connection lost: ${err.message}`));

  async function transaction(work) {
    const client = await pool.connect();
    let broken;
    const onError = (err) => (broken = err);
    client.on("error", onError);
    try {
      await client.query("BEGIN");
      const result = await work({ query: queryOn(client) });
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(onError);
      throw err;
    } finally {
      client.off("error", onError);
      client.release(broken);
    }
  }

  return { query: queryOn(pool), transaction, end: () => pool.end() };
}

module.exports = { createPool, parseCaCert, isPostgresUrl, DUPLICATE_KEY };
