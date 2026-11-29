import { serve } from '@hono/node-server';
import pg from 'pg';

import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { readAuthConfig, readDatabaseConfig } from './config.js';
import { migrate } from './db/migrate.js';
import { makePool } from './db/pool.js';

/**
 * dc-auth's Node server (forge, behind Traefik). DB_MIGRATE=1 applies the
 * pending migrations first, as the production image does.
 */
const PORT = Number(process.env.PORT ?? 3000);
const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR ?? 'migrations';

const database = readDatabaseConfig();
const authConfig = readAuthConfig();

if (process.env.DB_MIGRATE === '1') {
  const client = new pg.Client({
    connectionString: database.url,
    connectionTimeoutMillis: 5_000,
  });
  await client.connect();
  try {
    const applied = await migrate(
      {
        query: (text, params) => client.query(text, params as Array<unknown>),
        exec: (text) => client.query(text),
      },
      MIGRATIONS_DIR,
    );
    // oxlint-disable-next-line no-console -- server startup log
    console.log(
      applied.length > 0
        ? `Migrations applied: ${applied.join(', ')}`
        : 'Database up to date',
    );
  } finally {
    await client.end();
  }
}

const pool = makePool(database.url, database.poolMax);
const auth = createAuth({ pool, ...authConfig });
const app = createApp({
  auth,
  baseURL: authConfig.baseURL,
  checkDatabase: async () => {
    await pool.query('SELECT 1');
    return true;
  },
});

const server = serve({ fetch: app.fetch, port: PORT }, ({ port }) => {
  // oxlint-disable-next-line no-console -- server startup log
  console.log(`dc-auth listening on port ${port}`);
});

// Coolify stops the container with SIGTERM: finish the requests in flight.
const shutdown = () => {
  server.close(() => {
    void pool.end().finally(() => process.exit(0));
  });
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
