import type { PostgresPool } from 'kysely';
import pg from 'pg';

/**
 * node-postgres waits forever for an unreachable host by default: the health
 * check must fail fast instead.
 */
const CONNECTION_TIMEOUT_MS = 5_000;

/** Pool of the running server, also what Better Auth's Kysely dialect uses. */
export const makePool = (url: string, max = 10): pg.Pool & PostgresPool => {
  const pool = new pg.Pool({
    connectionString: url,
    max,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
  });
  // An idle client that loses its connection must not crash the process.
  pool.on('error', (error) => {
    // oxlint-disable-next-line no-console -- server log
    console.error('Idle database client error:', error.message);
  });
  return pool;
};
