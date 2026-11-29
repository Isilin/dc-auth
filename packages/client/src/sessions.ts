/** A sign-in session of the app (one per browser), stored by the app. */
export interface StoredSession {
  /** The app's own id of the user (its users table). */
  readonly userId: string;
  /** dc-auth's id of the user (`sub` of the ID token). */
  readonly subject: string;
  /** ID token of the sign-in, sent back to dc-auth on sign-out. */
  readonly idToken: string | null;
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
}

/**
 * Where an app keeps its sessions. Only the sha256 of a session token is
 * stored: the database never sees the token itself.
 */
export interface SessionStore {
  readonly create: (
    tokenHash: string,
    session: Omit<StoredSession, 'lastSeenAt'>,
  ) => Promise<void>;
  /** The live (unexpired) session of a token hash, or null. */
  readonly find: (tokenHash: string) => Promise<StoredSession | null>;
  readonly extend: (tokenHash: string, expiresAt: Date) => Promise<void>;
  readonly delete: (tokenHash: string) => Promise<void>;
  /** Every session of a dc-auth user (back-channel logout). */
  readonly deleteBySubject: (subject: string) => Promise<void>;
}

/** A store in memory: tests, and local development without a database. */
export const memorySessionStore = (
  now: () => Date = () => new Date(),
): SessionStore => {
  const sessions = new Map<string, StoredSession>();
  return {
    create: async (tokenHash, session) => {
      sessions.set(tokenHash, { ...session, lastSeenAt: now() });
    },
    find: async (tokenHash) => {
      const session = sessions.get(tokenHash);
      return session && session.expiresAt > now() ? session : null;
    },
    extend: async (tokenHash, expiresAt) => {
      const session = sessions.get(tokenHash);
      if (session) {
        sessions.set(tokenHash, { ...session, expiresAt, lastSeenAt: now() });
      }
    },
    delete: async (tokenHash) => {
      sessions.delete(tokenHash);
    },
    deleteBySubject: async (subject) => {
      for (const [hash, session] of sessions) {
        if (session.subject === subject) {
          sessions.delete(hash);
        }
      }
    },
  };
};
