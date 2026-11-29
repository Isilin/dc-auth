import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * One connection: `query` without parameters uses the simple query protocol,
 * which runs a whole migration file. node-postgres clients and PGlite fit.
 */
export interface MigrationConnection {
  readonly query: (
    text: string,
    params?: ReadonlyArray<unknown>,
  ) => Promise<{ rows: ReadonlyArray<Record<string, unknown>> }>;
  readonly exec: (text: string) => Promise<unknown>;
}

/** Arbitrary key: one migration run at a time. */
const LOCK_KEY = 4_727_202;

const HISTORY_DDL = `
  CREATE TABLE IF NOT EXISTS public.schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`;

/** The `NNNN_name.sql` files of `dir`, in order. */
export const listMigrations = async (
  dir: string,
): Promise<ReadonlyArray<string>> =>
  (await readdir(dir)).filter((file) => /^\d{4}_.+\.sql$/.test(file)).sort();

/**
 * Refuses a database that already has tables but no migration history: a
 * database filled by other means must never receive the first migration.
 */
const assertManaged = async (connection: MigrationConnection) => {
  const { rows } = await connection.query(`
    SELECT
      to_regclass('public.schema_migrations') IS NOT NULL AS has_history,
      EXISTS (
        SELECT FROM information_schema.tables WHERE table_schema = 'public'
      ) AS has_tables
  `);
  const [state] = rows;
  if (!state?.has_history && state?.has_tables) {
    throw new Error(
      'Refusing to migrate: tables exist in public without migration history.',
    );
  }
};

/**
 * Applies the migrations of `dir` not applied yet, all in one transaction.
 * Returns their names.
 */
export const migrate = async (
  connection: MigrationConnection,
  dir: string,
): Promise<ReadonlyArray<string>> => {
  const files = await listMigrations(dir);
  await connection.exec('BEGIN');
  try {
    await connection.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
    await assertManaged(connection);
    await connection.exec(HISTORY_DDL);

    const { rows } = await connection.query(
      'SELECT name FROM public.schema_migrations',
    );
    const done = new Set(rows.map((row) => String(row.name)));

    const applied: Array<string> = [];
    for (const file of files.filter((name) => !done.has(name))) {
      await connection.exec(await readFile(join(dir, file), 'utf8'));
      await connection.query(
        'INSERT INTO public.schema_migrations (name) VALUES ($1)',
        [file],
      );
      applied.push(file);
    }

    await connection.exec('COMMIT');
    return applied;
  } catch (error) {
    await connection.exec('ROLLBACK');
    throw error;
  }
};
