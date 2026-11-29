import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';

import { pgSessionStore, sessionTableSql } from './pg.js';

describe('pgSessionStore', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await PGlite.create();
    await db.exec(`CREATE SCHEMA private; ${sessionTableSql()}`);
  });

  afterAll(async () => {
    await db.close();
  });

  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);

  it('keeps, extends and deletes sessions', async () => {
    const store = pgSessionStore(db);
    await store.create('hash-a', {
      userId: 'user-1',
      subject: 'sub-1',
      idToken: 'id-token',
      expiresAt: inDays(30),
    });
    const found = await store.find('hash-a');
    expect(found).toMatchObject({
      userId: 'user-1',
      subject: 'sub-1',
      idToken: 'id-token',
    });

    const later = inDays(60);
    await store.extend('hash-a', later);
    expect((await store.find('hash-a'))?.expiresAt.getTime()).toBe(
      later.getTime(),
    );

    await store.delete('hash-a');
    expect(await store.find('hash-a')).toBeNull();
  });

  it('ignores expired sessions and deletes them on the next sign-in', async () => {
    const store = pgSessionStore(db);
    await store.create('hash-old', {
      userId: 'user-2',
      subject: 'sub-2',
      idToken: null,
      expiresAt: inDays(-1),
    });
    expect(await store.find('hash-old')).toBeNull();
    await store.create('hash-new', {
      userId: 'user-2',
      subject: 'sub-2',
      idToken: null,
      expiresAt: inDays(1),
    });
    const { rows } = await db.query(
      "SELECT 1 FROM private.session WHERE token_hash = 'hash-old'",
    );
    expect(rows).toHaveLength(0);
  });

  it('signs a dc-auth account out of every browser', async () => {
    const store = pgSessionStore(db);
    for (const hash of ['hash-x', 'hash-y']) {
      await store.create(hash, {
        userId: 'user-3',
        subject: 'sub-3',
        idToken: null,
        expiresAt: inDays(1),
      });
    }
    await store.deleteBySubject('sub-3');
    expect(await store.find('hash-x')).toBeNull();
    expect(await store.find('hash-y')).toBeNull();
  });

  it('refuses a table name that is not an identifier', () => {
    expect(() =>
      pgSessionStore(db, { table: 'session; DROP TABLE x' }),
    ).toThrow();
  });
});
