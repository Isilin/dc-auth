import { readFile } from 'node:fs/promises';

import { createAuth } from './auth.js';
import { runCommand } from './commands.js';
import { readAuthConfig, readDatabaseConfig } from './config.js';
import { makePool } from './db/pool.js';

// `node dist/cli.js <command>` in the container (see commands.ts).
const pool = makePool(readDatabaseConfig().url, 2);
try {
  const lines = await runCommand(
    createAuth({ pool, ...readAuthConfig() }),
    process.argv.slice(2),
    (path) => readFile(path, 'utf8'),
  );
  // oxlint-disable-next-line no-console -- CLI output
  console.log(lines.join('\n'));
} catch (error) {
  // oxlint-disable-next-line no-console -- CLI output
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
