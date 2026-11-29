import type { SessionStore, StoredSession } from './sessions.js';

/** What the store needs from a node-postgres Pool or Client (or PGlite). */
export interface Queryable {
  query(
    text: string,
    params?: Array<unknown>,
  ): Promise<{ rows: Array<unknown> }>;
}

const TABLE_NAME = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/;

const checkTable = (table: string): string => {
  if (!TABLE_NAME.test(table)) {
    throw new Error(`Invalid session table name: ${table}`);
  }
  return table;
};

/**
 * The session table the Postgres store expects. `user_id` is text so any
 * id type fits; an app may declare it uuid with a foreign key instead.
 */
export const sessionTableSql = (table = 'private.session'): string => {
  const name = checkTable(table);
  const bare = name.split('.').at(-1);
  return `CREATE TABLE ${name} (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL,
  subject text NOT NULL,
  id_token text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ${bare}_subject_idx ON ${name} (subject);
CREATE INDEX ${bare}_expires_at_idx ON ${name} (expires_at);`;
};

const toSession = (value: unknown): StoredSession => {
  const row = value as Record<string, unknown>;
  return {
    userId: String(row.user_id),
    subject: String(row.subject),
    idToken: typeof row.id_token === 'string' ? row.id_token : null,
    expiresAt: new Date(row.expires_at as string | Date),
    lastSeenAt: new Date(row.last_seen_at as string | Date),
  };
};

/** Sessions in a Postgres table (see `sessionTableSql`). */
export const pgSessionStore = (
  db: Queryable,
  { table = 'private.session' }: { table?: string } = {},
): SessionStore => {
  const name = checkTable(table);
  return {
    create: async (tokenHash, session) => {
      // Expired sessions go when new ones come.
      await db.query(`DELETE FROM ${name} WHERE expires_at < now()`);
      await db.query(
        `INSERT INTO ${name} (token_hash, user_id, subject, id_token, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          tokenHash,
          session.userId,
          session.subject,
          session.idToken,
          session.expiresAt.toISOString(),
        ],
      );
    },
    find: async (tokenHash) => {
      const { rows } = await db.query(
        `SELECT user_id, subject, id_token, expires_at, last_seen_at
         FROM ${name} WHERE token_hash = $1 AND expires_at > now()`,
        [tokenHash],
      );
      const [row] = rows;
      return row ? toSession(row) : null;
    },
    extend: async (tokenHash, expiresAt) => {
      await db.query(
        `UPDATE ${name} SET expires_at = $2, last_seen_at = now()
         WHERE token_hash = $1`,
        [tokenHash, expiresAt.toISOString()],
      );
    },
    delete: async (tokenHash) => {
      await db.query(`DELETE FROM ${name} WHERE token_hash = $1`, [tokenHash]);
    },
    deleteBySubject: async (subject) => {
      await db.query(`DELETE FROM ${name} WHERE subject = $1`, [subject]);
    },
  };
};
