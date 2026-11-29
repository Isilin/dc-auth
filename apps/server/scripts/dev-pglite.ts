// dc-auth on an in-memory Postgres (PGlite), for local development without
// a database: `pnpm dev:local`, then http://localhost:3100. Creates an admin
// account (00001) and prints its password. Nothing is kept.
import { PGlite } from '@electric-sql/pglite';
import { serve } from '@hono/node-server';
import { fileURLToPath } from 'node:url';

import { createApp } from '../src/app.js';
import { createAuth } from '../src/auth.js';
import { runCommand } from '../src/commands.js';
import { migrate } from '../src/db/migrate.js';
import { pgliteAsPool, pgliteMigrationConnection } from '../src/db/pglite.js';

const PORT = Number(process.env.PORT ?? 3100);
const BASE_URL = `http://localhost:${PORT}`;
const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));

const db = await PGlite.create();
await migrate(pgliteMigrationConnection(db), MIGRATIONS_DIR);
const auth = createAuth({
  pool: pgliteAsPool(db),
  baseURL: BASE_URL,
  secret: 'local-development-secret-not-for-production',
});
const lines = await runCommand(
  auth,
  ['admin:create', '00001', 'Admin', 'local'],
  async () => '',
);

const app = createApp({
  auth,
  baseURL: BASE_URL,
  checkDatabase: async () => true,
});
serve({ fetch: app.fetch, port: PORT }, () => {
  // oxlint-disable-next-line no-console -- dev server output
  console.log(`dc-auth (PGlite) on ${BASE_URL}\n${lines.join('\n')}`);
});
