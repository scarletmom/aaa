const context = require("../context");
const { createPool, parseCaCert } = require("./pg");
const { migrate } = require("./migrations");

const tls = { caCert: parseCaCert(process.env.POSTGRES_CA_CERT), disableSsl: process.env.POSTGRES_SSL === "false" };

/** The current workspace's pool. */
function getPool() {
  const workspace = context.current();
  if (!workspace.connection) throw new Error("The website database is not configured.");
  return workspace.local("pool", () => createPool(workspace.connection, tls));
}

const transaction = (work) => getPool().transaction(work);

// A separate pool for another database URL, with the same TLS settings; used by scripts that copy between databases.
const poolFor = (url) => createPool({ url }, { ...tls, max: 2 });

/** Brings the current workspace's database up to date (tables and migrations), once (again after a failure). The server does the same. */
function ensureSchema() {
  const workspace = context.current();
  return workspace.local("schema", () =>
    getPool()
      .transaction(migrate)
      .catch((err) => {
        workspace.locals.delete("schema");
        throw err;
      })
  );
}

module.exports = {
  get configured() {
    return Boolean(context.current().connection);
  },
  getPool,
  transaction,
  poolFor,
  ensureSchema,
  tls,
};
