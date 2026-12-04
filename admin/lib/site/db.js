const mysql = require("mysql2/promise");
const context = require("../context");

// Same variables as link-gate's server, so its .env lines can be copied over unchanged.
function parseCaCert(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (value.includes("BEGIN CERTIFICATE")) return value.replace(/\\n/g, "\n");
  return Buffer.from(value, "base64").toString("utf8");
}

const caCert = parseCaCert(process.env.MYSQL_CA_CERT);
const disableSsl = process.env.MYSQL_SSL === "false";

function sslOptions() {
  if (disableSsl) return undefined;
  if (caCert) return { ca: caCert, rejectUnauthorized: true, minVersion: "TLSv1.2" };
  return { rejectUnauthorized: false, minVersion: "TLSv1.2" };
}

function createPool(connection) {
  return mysql.createPool({
    ...connection,
    ssl: sslOptions(),
    waitForConnections: true,
    connectTimeout: 5000,
    connectionLimit: 5,
    maxIdle: 2,
    idleTimeout: 60000,
    enableKeepAlive: true,
    charset: "utf8mb4_general_ci",
    timezone: "Z",
  });
}

/** The current workspace's pool. */
function getPool() {
  const workspace = context.current();
  if (!workspace.connection) throw new Error("The website database is not configured.");
  return workspace.local("pool", () => createPool(workspace.connection));
}

async function transaction(work) {
  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

// A separate pool for another database URL, with the same TLS settings; used by scripts that copy between databases.
function poolFor(url) {
  return mysql.createPool({ uri: url, ssl: sslOptions(), connectTimeout: 5000, connectionLimit: 2, charset: "utf8mb4_general_ci", timezone: "Z" });
}

/** Runs `setup` once per workspace database (again after a failure), e.g. to create a table on first use. */
function oncePerDatabase(setup) {
  const key = Symbol("setup");
  return () => {
    const workspace = context.current();
    if (!workspace.locals.has(key))
      workspace.locals.set(
        key,
        Promise.resolve()
          .then(setup)
          .catch((err) => {
            workspace.locals.delete(key);
            throw err;
          })
      );
    return workspace.locals.get(key);
  };
}

module.exports = {
  get configured() {
    return Boolean(context.current().connection);
  },
  getPool,
  transaction,
  poolFor,
  oncePerDatabase,
};
