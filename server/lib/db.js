const { config } = require("./config");
const { createPool } = require("./pg");
const { migrate } = require("./migrations");

let pool = null;

function getPool() {
  if (pool) return pool;
  const { url, host, port, user, password, name, caCert, disableSsl } = config.database;
  pool = createPool(url ? { url } : { host, port, user, password, database: name }, { caCert, disableSsl });
  return pool;
}

/** Creates the tables a database lacks and runs its pending migrations; the admin does the same. */
async function start() {
  const ran = await getPool().transaction(migrate);
  if (ran.length) console.log(`database updated: ${ran.join(", ")}`);
}

async function close() {
  if (!pool) return;
  await pool.end();
  pool = null;
}

module.exports = { getPool, start, close };
