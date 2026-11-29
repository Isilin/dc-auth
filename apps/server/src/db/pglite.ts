import type { PGlite } from '@electric-sql/pglite';
import type { PostgresPool, PostgresPoolClient } from 'kysely';

import type { MigrationConnection } from './migrate.js';

type Command = 'UPDATE' | 'DELETE' | 'INSERT' | 'SELECT' | 'MERGE';

const commandOf = (sql: string): Command => {
  const verb = /^\s*(\w+)/.exec(sql)?.[1]?.toUpperCase();
  return verb === 'UPDATE' ||
    verb === 'DELETE' ||
    verb === 'INSERT' ||
    verb === 'MERGE'
    ? verb
    : 'SELECT';
};

/**
 * PGlite behind the pool interface of Kysely's Postgres dialect: tests and
 * schema generation run the very code path of production (node-postgres),
 * on an in-memory Postgres. PGlite has a single connection: callers must not
 * run transactions concurrently, which sequential tests never do.
 */
export const pgliteAsPool = (db: PGlite): PostgresPool => {
  const client: PostgresPoolClient = {
    query: (async (sql: string, parameters: ReadonlyArray<unknown>) => {
      const result = await db.query(sql, parameters as Array<unknown>);
      return {
        command: commandOf(sql),
        rowCount: result.affectedRows ?? result.rows.length,
        rows: result.rows,
      };
    }) as PostgresPoolClient['query'],
    release: () => undefined,
  };
  return {
    connect: async () => client,
    end: async () => undefined,
    options: {},
  };
};

export const pgliteMigrationConnection = (db: PGlite): MigrationConnection => ({
  query: (text, params) => db.query(text, params as Array<unknown>),
  exec: (text) => db.exec(text),
});
