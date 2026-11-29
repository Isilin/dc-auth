import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import {
  createRemoteJWKSet,
  customFetch as joseCustomFetch,
  jwtVerify,
  type JWTVerifyGetKey,
} from 'jose';
import * as oidc from 'openid-client';

import { hashToken, randomToken, seal, unseal } from './crypto.js';
import type { SessionStore } from './sessions.js';

export { memorySessionStore } from './sessions.js';
export type { SessionStore, StoredSession } from './sessions.js';

/** Who signed in, from dc-auth's ID token. */
export interface Identity {
  /** dc-auth's stable id of the account. */
  readonly subject: string;
  /** Id of the Dreadcast character (5 digits), the player's login. */
  readonly dreadcastId: string;
  /** Name of the character. */
  readonly name: string;
}

export interface DcAuthOptions<User> {
  /** dc-auth's issuer: https://dc-auth.isilinbn.fr/api/auth in production. */
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  /** Encrypts the short-lived sign-in cookie: 32 characters at least. */
  readonly secret: string;
  readonly sessions: SessionStore;
  /**
   * Called once per sign-in: finds or creates the app's user of this
   * identity and returns its id (the app's users table).
   */
  readonly onLogin: (identity: Identity) => Promise<string>;
  /** Loads the app's user of a session; null refuses the session. */
  readonly loadUser: (userId: string) => Promise<User | null>;
  /**
   * Public origin of the app, such as https://dc-simulator.isilinbn.fr.
   * Without it, the origin of each request is used (previews), upgraded to
   * https when the proxy says so (X-Forwarded-Proto).
   */
  readonly origin?: string;
  /** Where the routes live: /api/auth by default. */
  readonly basePath?: string;
  /** Session cookie: `dc_session` on path /api by default. */
  readonly cookie?: { readonly name?: string; readonly path?: string };
  /** Session lifetime, extended while used: 30 days by default. */
  readonly sessionTtlSeconds?: number;
  /** Where dc-auth sends the browser after a sign-out: `/` by default. */
  readonly postLogoutPath?: string;
  /** Answer to a request without a live session: 401 JSON by default. */
  readonly unauthorized?: (c: Context) => Response | Promise<Response>;
  /** For tests: the fetch used to reach dc-auth. */
  readonly fetch?: oidc.CustomFetch;
  readonly now?: () => Date;
}

export interface UserVariables<User> {
  readonly user: User;
}

export interface MaybeUserVariables<User> {
  /** null for guests (no session cookie, or a dead session). */
  readonly maybeUser: User | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const FLOW_COOKIE = 'dc_auth_flow';
const FLOW_MAX_AGE_SECONDS = 10 * 60;
const BACKCHANNEL_EVENT = 'http://schemas.openid.net/event/backchannel-logout';

/** A path of the app, never another origin (no open redirect). */
const localPath = (value: unknown, fallback: string): string =>
  typeof value === 'string' &&
  value.startsWith('/') &&
  !value.startsWith('//') &&
  !value.startsWith('/\\')
    ? value
    : fallback;

const stringClaim = (value: unknown): string =>
  typeof value === 'string' ? value : '';

/**
 * Sign-in through dc-auth for a Hono app: the routes (`routes`, mounted at
 * the root of the app) and the session middlewares. Sessions belong to the
 * app; dc-auth only proves who signs in, and tells the app (back-channel
 * logout) when an account must be signed out everywhere.
 */
export const createDcAuth = <User>(options: DcAuthOptions<User>) => {
  const {
    issuer,
    clientId,
    clientSecret,
    secret,
    sessions,
    onLogin,
    loadUser,
    basePath = '/api/auth',
    sessionTtlSeconds = 30 * 24 * 60 * 60,
    postLogoutPath = '/',
    now = () => new Date(),
  } = options;
  if (secret.length < 32) {
    throw new Error('dc-auth client: secret must hold 32 characters at least');
  }
  const cookieName = options.cookie?.name ?? 'dc_session';
  const cookiePath = options.cookie?.path ?? '/api';
  const unauthorized =
    options.unauthorized ??
    ((c: Context) => c.json({ error: 'Session absente ou expirée.' }, 401));

  // Discovery once, retried on the next request when dc-auth was down.
  let configuration: Promise<oidc.Configuration> | null = null;
  let jwks: JWTVerifyGetKey | null = null;
  const getConfiguration = () => {
    configuration ??= oidc
      .discovery(
        new URL(issuer),
        clientId,
        undefined,
        oidc.ClientSecretBasic(clientSecret),
        options.fetch ? { [oidc.customFetch]: options.fetch } : undefined,
      )
      .catch((error: unknown) => {
        configuration = null;
        throw error;
      });
    return configuration;
  };
  const getJwks = async () => {
    if (!jwks) {
      const uri = (await getConfiguration()).serverMetadata().jwks_uri;
      if (!uri) {
        throw new Error('dc-auth publishes no JWKS');
      }
      jwks = createRemoteJWKSet(
        new URL(uri),
        options.fetch
          ? {
              [joseCustomFetch]: (url, init) =>
                (options.fetch as oidc.CustomFetch)(url, init as never),
            }
          : undefined,
      );
    }
    return jwks;
  };

  const originOf = (c: Context): string => {
    if (options.origin) {
      return options.origin;
    }
    const url = new URL(c.req.url);
    if (c.req.header('x-forwarded-proto')?.split(',')[0]?.trim() === 'https') {
      url.protocol = 'https:';
    }
    return url.origin;
  };

  const cookieOptions = {
    path: cookiePath,
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
  } as const;

  const clearSession = (c: Context) =>
    deleteCookie(c, cookieName, cookieOptions);

  /** The user of the request's session cookie, or null. */
  const resolve = async (c: Context): Promise<User | null> => {
    const token = getCookie(c, cookieName);
    if (!token) {
      return null;
    }
    const tokenHash = await hashToken(token);
    const session = await sessions.find(tokenHash);
    const user = session ? await loadUser(session.userId) : null;
    if (!session || !user) {
      clearSession(c);
      return null;
    }
    const current = now();
    if (current.getTime() - session.lastSeenAt.getTime() >= DAY_MS) {
      await sessions.extend(
        tokenHash,
        new Date(current.getTime() + sessionTtlSeconds * 1000),
      );
    }
    return user;
  };

  const routes = new Hono();

  routes.get(`${basePath}/login`, async (c) => {
    const config = await getConfiguration();
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const redirectUri = `${originOf(c)}${basePath}/callback`;
    setCookie(
      c,
      FLOW_COOKIE,
      await seal(
        {
          verifier,
          state,
          nonce,
          redirectUri,
          returnTo: localPath(c.req.query('return'), '/'),
        },
        secret,
        FLOW_MAX_AGE_SECONDS,
      ),
      { ...cookieOptions, path: basePath, maxAge: FLOW_MAX_AGE_SECONDS },
    );
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: redirectUri,
      scope: 'openid profile',
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      state,
      nonce,
    });
    return c.redirect(url.href, 302);
  });

  routes.get(`${basePath}/callback`, async (c) => {
    const sealed = getCookie(c, FLOW_COOKIE);
    const flow = sealed ? await unseal(sealed, secret) : null;
    deleteCookie(c, FLOW_COOKIE, { ...cookieOptions, path: basePath });
    if (!flow) {
      // Expired or foreign: start again.
      return c.redirect(`${basePath}/login`, 303);
    }
    const returnTo = localPath(flow.returnTo, '/');

    // The URL dc-auth redirected to, as registered (not as the proxy
    // forwarded it).
    const current = new URL(stringClaim(flow.redirectUri));
    current.search = new URL(c.req.url).search;
    if (current.searchParams.has('error')) {
      return c.redirect(returnTo, 303);
    }

    const tokens = await oidc.authorizationCodeGrant(
      await getConfiguration(),
      current,
      {
        pkceCodeVerifier: stringClaim(flow.verifier),
        expectedState: stringClaim(flow.state),
        expectedNonce: stringClaim(flow.nonce),
        idTokenExpected: true,
      },
    );
    const claims = tokens.claims();
    if (!claims) {
      throw new Error('dc-auth returned no ID token');
    }
    const identity: Identity = {
      subject: claims.sub,
      dreadcastId: stringClaim(claims.preferred_username),
      name: stringClaim(claims.name),
    };
    const userId = await onLogin(identity);

    const token = randomToken();
    await sessions.create(await hashToken(token), {
      userId,
      subject: identity.subject,
      idToken: tokens.id_token ?? null,
      expiresAt: new Date(now().getTime() + sessionTtlSeconds * 1000),
    });
    // The browser keeps the cookie as long as it can (400 days): the store
    // decides when the session ends.
    setCookie(c, cookieName, token, {
      ...cookieOptions,
      maxAge: 400 * 24 * 60 * 60,
    });
    return c.redirect(returnTo, 303);
  });

  // Signs out of the app and of dc-auth: the answer holds the dc-auth URL
  // the browser must open (which signs the other apps out too).
  routes.post(`${basePath}/logout`, async (c) => {
    c.header('Cache-Control', 'no-store');
    const token = getCookie(c, cookieName);
    let idToken: string | null = null;
    if (token) {
      const tokenHash = await hashToken(token);
      idToken = (await sessions.find(tokenHash))?.idToken ?? null;
      await sessions.delete(tokenHash);
    }
    clearSession(c);
    const postLogout = `${originOf(c)}${postLogoutPath}`;
    const endSessionUrl = oidc
      .buildEndSessionUrl(await getConfiguration(), {
        post_logout_redirect_uri: postLogout,
        ...(idToken ? { id_token_hint: idToken } : { client_id: clientId }),
      })
      .toString();
    return c.json({ endSessionUrl }, 200);
  });

  // OpenID Connect Back-Channel Logout: dc-auth signs an account out (admin
  // reset, ban, sign-out elsewhere); its sessions here end too.
  routes.post(`${basePath}/backchannel-logout`, async (c) => {
    c.header('Cache-Control', 'no-store');
    const form = await c.req.parseBody();
    const logoutToken = form.logout_token;
    if (typeof logoutToken !== 'string') {
      return c.json({ error: 'invalid_request' }, 400);
    }
    const config = await getConfiguration();
    try {
      const { payload } = await jwtVerify(logoutToken, await getJwks(), {
        issuer: config.serverMetadata().issuer,
        audience: clientId,
        typ: 'logout+jwt',
        maxTokenAge: '5m',
      });
      const events = payload.events as Record<string, unknown> | undefined;
      if (
        !events ||
        typeof events[BACKCHANNEL_EVENT] !== 'object' ||
        'nonce' in payload ||
        typeof payload.sub !== 'string'
      ) {
        return c.json({ error: 'invalid_request' }, 400);
      }
      await sessions.deleteBySubject(payload.sub);
      return c.body(null, 200);
    } catch {
      return c.json({ error: 'invalid_request' }, 400);
    }
  });

  return {
    routes,
    /** Requires a live session (401 by default otherwise). */
    requireUser: createMiddleware<{ Variables: UserVariables<User> }>(
      async (c, next) => {
        const user = await resolve(c);
        if (!user) {
          return unauthorized(c);
        }
        c.set('user', user);
        await next();
      },
    ),
    /** Guests allowed: `maybeUser` is null without a live session. */
    optionalUser: createMiddleware<{ Variables: MaybeUserVariables<User> }>(
      async (c, next) => {
        c.set('maybeUser', await resolve(c));
        await next();
      },
    ),
    resolve,
  };
};

export type DcAuth<User> = ReturnType<typeof createDcAuth<User>>;
