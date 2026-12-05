import { PGlite } from '@electric-sql/pglite';
import { fileURLToPath } from 'node:url';

import { createApp } from '../apps/server/src/app.js';
import { createAuth, type Auth } from '../apps/server/src/auth.js';
import { registerClient } from '../apps/server/src/commands.js';
import { migrate } from '../apps/server/src/db/migrate.js';
import {
  pgliteAsPool,
  pgliteMigrationConnection,
} from '../apps/server/src/db/pglite.js';
import { placeholderEmail } from '../apps/server/src/identity.js';
import { makeFailureLimiter } from '../apps/server/src/limiter.js';

export const DC_AUTH = 'https://dc-auth.test';
export const ISSUER = `${DC_AUTH}/api/auth`;
const MIGRATIONS_DIR = fileURLToPath(
  new URL('../apps/server/migrations', import.meta.url),
);

type Fetcher = (request: Request) => Response | Promise<Response>;

/**
 * Routes requests by host to in-process apps: dc-auth, and the apps signing
 * in through it. Stands for the network in tests (global fetch included, for
 * the back-channel logout dc-auth sends).
 */
export const makeNetwork = () => {
  const hosts = new Map<string, Fetcher>();
  const fetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const request = new Request(input, init);
    const handler = hosts.get(new URL(request.url).host);
    if (!handler) {
      throw new Error(`No host for ${request.url}`);
    }
    return handler(request);
  };
  return {
    fetch,
    route: (origin: string, handler: Fetcher) => {
      hosts.set(new URL(origin).host, handler);
    },
  };
};

export interface DcAuthServer {
  readonly auth: Auth;
  readonly fetch: Fetcher;
  readonly db: PGlite;
  readonly close: () => Promise<void>;
}

export const startDcAuth = async (): Promise<DcAuthServer> => {
  const db = await PGlite.create();
  await migrate(pgliteMigrationConnection(db), MIGRATIONS_DIR);
  const auth = createAuth({
    pool: pgliteAsPool(db),
    baseURL: DC_AUTH,
    secret: 'test-secret-test-secret-test-secret-0123',
    accountLimiter: makeFailureLimiter({ max: 10, windowMs: 15 * 60 * 1000 }),
  });
  const app = createApp({
    auth,
    baseURL: DC_AUTH,
    checkDatabase: async () => {
      await db.query('SELECT 1');
      return true;
    },
  });
  return {
    auth,
    fetch: (request) => app.fetch(request),
    db,
    close: () => db.close(),
  };
};

/** A player or admin account, created as the CLI does. */
export const createAccount = async (
  auth: Auth,
  username: string,
  password: string,
  role: 'admin' | 'user' = 'user',
): Promise<string> => {
  const { user } = await auth.api.createUser({
    body: {
      email: placeholderEmail(username),
      password,
      name: `Perso ${username}`,
      role,
      data: { username },
    },
  });
  return user.id;
};

export const registerTestClient = async (
  auth: Auth,
  origin: string,
  {
    redirectOrigin = origin,
    name = 'test app',
  }: { redirectOrigin?: string; name?: string } = {},
) => {
  const client = await registerClient(auth, {
    name,
    redirectUris: [`${redirectOrigin}/api/auth/callback`],
    postLogoutRedirectUris: [`${redirectOrigin}/`],
    backchannelLogoutUri: `${origin}/api/auth/backchannel-logout`,
  });
  return {
    clientId: client.client_id,
    clientSecret: client.client_secret ?? '',
  };
};

interface StoredCookie {
  readonly value: string;
  readonly path: string;
}

/**
 * A browser: cookies per host, redirects followed by hand (each response is
 * visible), forms posted with their Origin.
 */
export const makeBrowser = (
  network: {
    fetch: (
      input: string | URL | Request,
      init?: RequestInit,
    ) => Promise<Response>;
  },
  ip = '203.0.113.7',
) => {
  const jars = new Map<string, Map<string, StoredCookie>>();

  const store = (url: URL, response: Response) => {
    const jar = jars.get(url.host) ?? new Map<string, StoredCookie>();
    jars.set(url.host, jar);
    for (const header of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = header
        .split(';')
        .map((part) => part.trim());
      const separator = pair.indexOf('=');
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      const attribute = (key: string) =>
        attributes
          .find((item) => item.toLowerCase().startsWith(`${key}=`))
          ?.slice(key.length + 1);
      const maxAge = attribute('max-age');
      const expires = attribute('expires');
      const removed =
        value === '' ||
        (maxAge !== undefined && Number(maxAge) <= 0) ||
        (expires !== undefined && new Date(expires).getTime() < Date.now());
      if (removed) {
        jar.delete(name);
      } else {
        jar.set(name, { value, path: attribute('path') ?? '/' });
      }
    }
  };

  const cookieHeader = (url: URL): string =>
    [...(jars.get(url.host) ?? new Map<string, StoredCookie>())]
      .filter(([, cookie]) => url.pathname.startsWith(cookie.path))
      .map(([name, cookie]) => `${name}=${cookie.value}`)
      .join('; ');

  const send = async (
    url: URL,
    init: {
      method?: string;
      body?: URLSearchParams;
      headers?: Record<string, string>;
    } = {},
  ): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set('x-forwarded-for', ip);
    headers.set('accept', 'text/html');
    const cookies = cookieHeader(url);
    if (cookies) {
      headers.set('cookie', cookies);
    }
    if (init.body) {
      headers.set('content-type', 'application/x-www-form-urlencoded');
      headers.set('origin', url.origin);
    }
    const response = await network.fetch(url, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers,
      body: init.body,
      redirect: 'manual',
    });
    store(url, response);
    return response;
  };

  /** Follows redirects; returns the last response and its URL. */
  const follow = async (
    first: Response,
    from: URL,
  ): Promise<{
    response: Response;
    url: URL;
    visited: ReadonlyArray<string>;
  }> => {
    let response = first;
    let url = from;
    const visited: Array<string> = [url.href];
    for (let hop = 0; hop < 15; hop += 1) {
      const location = response.headers.get('location');
      if (response.status < 300 || response.status >= 400 || !location) {
        return { response, url, visited };
      }
      url = new URL(location, url);
      visited.push(url.href);
      response = await send(url);
    }
    throw new Error(`Too many redirects: ${visited.join(' -> ')}`);
  };

  return {
    get: async (href: string) => {
      const url = new URL(href);
      return follow(await send(url), url);
    },
    submit: async (href: string, fields: Record<string, string>) => {
      const url = new URL(href);
      return follow(
        await send(url, { body: new URLSearchParams(fields) }),
        url,
      );
    },
    post: (href: string, headers: Record<string, string> = {}) =>
      send(new URL(href), { method: 'POST', headers }),
    cookie: (host: string, name: string) => jars.get(host)?.get(name)?.value,
  };
};

/** Value of a hidden input in a page (HTML-unescaped). */
export const hiddenField = (html: string, name: string): string | undefined => {
  const match = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  return match?.[1]
    ?.replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>');
};
