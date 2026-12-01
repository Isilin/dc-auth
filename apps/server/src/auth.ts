import { oauthProvider } from '@better-auth/oauth-provider';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { admin, jwt, username } from 'better-auth/plugins';
import { PostgresDialect, type PostgresPool } from 'kysely';

import { isDreadcastId } from './identity.js';
import { makeFailureLimiter, type FailureLimiter } from './limiter.js';
import {
  hashPassword,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  verifyPassword,
} from './passwords.js';
import { allowLocalhost, validateRedirectUri } from './redirect-uris.js';

const DAY_SECONDS = 24 * 60 * 60;
const SIGN_IN_PATH = '/sign-in/username';

export const LOGIN_PAGE = '/connexion';

export interface AuthDeps {
  readonly pool: PostgresPool;
  /** Public address of dc-auth, such as https://dc-auth.isilinbn.fr. */
  readonly baseURL: string;
  /** At least 32 characters: signs cookies and the OAuth queries. */
  readonly secret: string;
  /** Address ranges of the reverse proxy (Traefik), for the client IP. */
  readonly trustedProxies?: ReadonlyArray<string>;
  /** Failed sign-ins per account (10 in 15 minutes by default). */
  readonly accountLimiter?: FailureLimiter;
}

const usernameOf = (body: unknown): string =>
  typeof body === 'object' &&
  body !== null &&
  'username' in body &&
  typeof body.username === 'string'
    ? body.username
    : '';

/**
 * Better Auth for dc-auth: players sign in with their Dreadcast id and a
 * password; there is no sign-up, no email, no password reset by mail (the
 * admin resets). The OAuth provider makes it the OpenID Connect issuer of
 * the Dreadcast tools.
 */
export const createAuth = ({
  pool,
  baseURL,
  secret,
  trustedProxies,
  accountLimiter = makeFailureLimiter({ max: 10, windowMs: 15 * 60 * 1000 }),
}: AuthDeps) =>
  betterAuth({
    appName: 'dc-auth',
    baseURL,
    secret,
    database: { dialect: new PostgresDialect({ pool }), type: 'postgres' },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      password: { hash: hashPassword, verify: verifyPassword },
    },
    session: {
      expiresIn: 30 * DAY_SECONDS,
      updateAge: DAY_SECONDS,
    },
    // Only the Dreadcast id signs in. `/token` belongs to the JWT plugin:
    // OAuth clients use `/oauth2/token`.
    disabledPaths: [
      '/sign-up/email',
      '/sign-in/email',
      '/is-username-available',
      '/request-password-reset',
      '/reset-password',
      '/token',
    ],
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 120,
      customRules: {
        [SIGN_IN_PATH]: { window: 60, max: 5 },
        '/change-password': { window: 60, max: 5 },
      },
    },
    advanced: {
      cookiePrefix: 'dc-auth',
      useSecureCookies: true,
      ipAddress: {
        ipAddressHeaders: ['x-forwarded-for'],
        ...(trustedProxies && trustedProxies.length > 0
          ? { trustedProxies: [...trustedProxies] }
          : {}),
      },
    },
    hooks: {
      // Per account, on top of the per-IP rate limit: the ids are public in
      // the game, the password is the only secret.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== SIGN_IN_PATH) {
          return;
        }
        if (accountLimiter.isBlocked(usernameOf(ctx.body))) {
          throw new APIError('TOO_MANY_REQUESTS', {
            message: 'Too many failed sign-ins for this account.',
          });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== SIGN_IN_PATH) {
          return;
        }
        const key = usernameOf(ctx.body);
        if (ctx.context.returned instanceof APIError) {
          if (ctx.context.returned.status !== 'TOO_MANY_REQUESTS') {
            accountLimiter.recordFailure(key);
          }
        } else if (ctx.context.newSession) {
          accountLimiter.reset(key);
        }
      }),
    },
    plugins: [
      username({
        usernameValidator: isDreadcastId,
        usernameNormalization: false,
        displayUsername: false,
      }),
      admin(),
      jwt({ disableSettingJwtHeader: true }),
      oauthProvider({
        loginPage: LOGIN_PAGE,
        // Every client skips consent (first-party tools).
        consentPage: LOGIN_PAGE,
        scopes: ['openid', 'profile'],
        requireOpenId: true,
        // Sign-in and post-logout redirects alike: the plugin only applies
        // it to sign-in, patches/@better-auth__oauth-provider@1.7.28.patch
        // extends it to the end-session endpoint.
        validateRedirectUri,
        allowInsecureRedirectUri: allowLocalhost,
        customIdTokenClaims: ({ user }) => ({
          preferred_username: user.username,
          name: user.name,
        }),
      }),
    ],
  });

export type Auth = ReturnType<typeof createAuth>;
