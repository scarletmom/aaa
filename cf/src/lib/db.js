import pg from "pg";

/**
 * A PostgreSQL connection through the HYPERDRIVE binding, or null when the worker has none (saving is then skipped).
 * Hyperdrive keeps the TLS connection to the database warm, so each request's connection is cheap.
 */
export async function connect(env) {
  if (!env.HYPERDRIVE) return null;
  const client = new pg.Client({ connectionString: env.HYPERDRIVE.connectionString });
  await client.connect();
  return client;
}
