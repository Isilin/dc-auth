import { APIError } from 'better-auth/api';
import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';

import type { Auth } from './auth.js';
import { isDreadcastId, placeholderEmail } from './identity.js';
import { AdminPage, type AccountRow, type AdminNotice } from './pages/admin.js';
import { ComptePage } from './pages/compte.js';
import { ConnexionPage } from './pages/connexion.js';
import type { SignedInUser } from './pages/layout.js';
import {
  clientIdOf,
  NEUTRAL_THEME,
  themeForClient,
  type AppTheme,
} from './pages/themes.js';
import { generatePassword } from './passwords.js';

export interface AppDeps {
  readonly auth: Auth;
  /** Public address of dc-auth (same as Better Auth's baseURL). */
  readonly baseURL: string;
  /** True when the database answers. */
  readonly checkDatabase: () => Promise<boolean>;
}

/** A path of this site, never another origin (no open redirect). */
const localPath = (value: unknown): string | undefined =>
  typeof value === 'string' &&
  value.startsWith('/') &&
  !value.startsWith('//') &&
  !value.startsWith('/\\')
    ? value
    : undefined;

const field = (form: Record<string, unknown>, name: string): string => {
  const value = form[name];
  return typeof value === 'string' ? value : '';
};

/** Copies the cookies Better Auth set onto the page's own response. */
const withCookies = (response: Response, from: Response): Response => {
  for (const cookie of from.headers.getSetCookie()) {
    response.headers.append('set-cookie', cookie);
  }
  return response;
};

/** The `code` of a Better Auth error body (`USER_ALREADY_EXISTS`...). */
const codeOf = (body: unknown): string => {
  const code = (body as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : '';
};

const errorCode = (error: unknown): string =>
  error instanceof APIError ? codeOf(error.body) : '';

const SIGN_IN_ERRORS: Readonly<Record<number, string>> = {
  403: 'Ce compte est désactivé.',
  429: 'Trop de tentatives : réessayez dans quelques minutes.',
};

export const createApp = ({ auth, baseURL, checkDatabase }: AppDeps) => {
  const origin = new URL(baseURL).origin;
  const app = new Hono();

  const currentUser = async (
    headers: Headers,
  ): Promise<SignedInUser | null> => {
    const session = await auth.api.getSession({ headers });
    if (!session) {
      return null;
    }
    const user = session.user as typeof session.user & {
      username?: string | null;
      role?: string | null;
    };
    return {
      id: user.id,
      name: user.name,
      username: user.username ?? '',
      isAdmin: user.role === 'admin',
    };
  };

  /**
   * Forms post from this site only: cookies are SameSite=Lax, and the Origin
   * header of a cross-site form is refused here.
   */
  const sameOrigin = createMiddleware(async (c, next) => {
    if (c.req.header('origin') !== origin) {
      return c.text('Origine refusée.', 403);
    }
    await next();
  });

  app.get('/health', async (c) =>
    (await checkDatabase().catch(() => false))
      ? c.json({ status: 'ok' })
      : c.json({ status: 'unavailable' }, 503),
  );

  // Better Auth: OpenID Connect endpoints, JWKS, sign-in API.
  app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));

  app.get('/', (c) => c.redirect('/compte'));

  // --- Sign-in ---------------------------------------------------------------

  /** Look of the app whose authorization request the sign-in resumes. */
  const themeOf = async (oauthQuery: string | undefined): Promise<AppTheme> => {
    const clientId = clientIdOf(oauthQuery);
    if (!clientId) {
      return NEUTRAL_THEME;
    }
    const context = await auth.$context;
    const client = await context.adapter
      .findOne<{ name?: string | null }>({
        model: 'oauthClient',
        where: [{ field: 'clientId', value: clientId }],
      })
      .catch(() => null);
    return themeForClient(client?.name);
  };

  app.get('/connexion', async (c) => {
    const url = new URL(c.req.url);
    // An app's authorization request lands here with its signed query.
    const oauthQuery = url.searchParams.has('sig')
      ? url.search.slice(1)
      : undefined;
    return c.html(
      <ConnexionPage
        oauthQuery={oauthQuery}
        returnTo={localPath(url.searchParams.get('retour'))}
        theme={await themeOf(oauthQuery)}
      />,
    );
  });

  app.post('/connexion', sameOrigin, async (c) => {
    const form = await c.req.parseBody();
    const username = field(form, 'username').trim();
    const oauthQuery = field(form, 'oauth_query') || undefined;
    const returnTo = localPath(form.retour);

    // Better Auth's own sign-in endpoint, asked for JSON: it answers with
    // the app's redirect when the form resumes an authorization request.
    const headers = new Headers(c.req.raw.headers);
    headers.set('content-type', 'application/json');
    headers.set('accept', 'application/json');
    headers.delete('content-length');
    headers.delete('sec-fetch-mode');
    const response = await auth.handler(
      new Request(new URL('/api/auth/sign-in/username', baseURL), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          username,
          password: field(form, 'password'),
          rememberMe: true,
          ...(oauthQuery ? { oauth_query: oauthQuery } : {}),
        }),
      }),
    );

    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      return withCookies(c.redirect(location, 303), response);
    }
    if (!response.ok) {
      return c.html(
        <ConnexionPage
          oauthQuery={oauthQuery}
          returnTo={returnTo}
          username={username}
          error={SIGN_IN_ERRORS[response.status] ?? 'Identifiants invalides.'}
          theme={await themeOf(oauthQuery)}
        />,
        response.status === 429 ? 429 : 401,
      );
    }
    const body = (await response.json().catch(() => null)) as {
      url?: unknown;
    } | null;
    const target =
      typeof body?.url === 'string' && body.url !== ''
        ? body.url
        : (returnTo ?? '/compte');
    return withCookies(c.redirect(target, 303), response);
  });

  app.post('/deconnexion', sameOrigin, async (c) => {
    const response = await auth.api.signOut({
      headers: c.req.raw.headers,
      asResponse: true,
    });
    return withCookies(c.redirect('/connexion', 303), response);
  });

  // --- Own account -----------------------------------------------------------

  const signInFirst = (c: Context, path: string) =>
    c.redirect(`/connexion?retour=${encodeURIComponent(path)}`, 303);

  app.get('/compte', async (c) => {
    const user = await currentUser(c.req.raw.headers);
    return user
      ? c.html(<ComptePage user={user} />)
      : signInFirst(c, '/compte');
  });

  app.post('/compte', sameOrigin, async (c) => {
    const user = await currentUser(c.req.raw.headers);
    if (!user) {
      return signInFirst(c, '/compte');
    }
    const form = await c.req.parseBody();
    const next = field(form, 'next');
    if (next !== field(form, 'confirm')) {
      return c.html(
        <ComptePage
          user={user}
          error="Les deux nouveaux mots de passe diffèrent."
        />,
        400,
      );
    }
    const response = await auth.api.changePassword({
      body: {
        currentPassword: field(form, 'current'),
        newPassword: next,
        revokeOtherSessions: true,
      },
      headers: c.req.raw.headers,
      asResponse: true,
    });
    if (!response.ok) {
      const code = codeOf(await response.json().catch(() => null));
      const error =
        code === 'PASSWORD_TOO_SHORT' || code === 'PASSWORD_TOO_LONG'
          ? 'Le nouveau mot de passe doit faire entre 10 et 72 caractères.'
          : response.status === 429
            ? 'Trop de tentatives : réessayez dans quelques minutes.'
            : 'Mot de passe actuel incorrect.';
      return c.html(<ComptePage user={user} error={error} />, 400);
    }
    return withCookies(
      await c.html(<ComptePage user={user} changed />),
      response,
    );
  });

  // --- Accounts (admin) --------------------------------------------------------

  const listAccounts = async (
    headers: Headers,
    query: string,
  ): Promise<ReadonlyArray<AccountRow>> => {
    const { users } = await auth.api.listUsers({
      query: { limit: 1000 },
      headers,
    });
    const needle = query.trim().toLowerCase();
    return users
      .map((raw) => {
        const user = raw as typeof raw & { username?: string | null };
        return {
          id: user.id,
          username: user.username ?? '',
          name: user.name,
          isAdmin: user.role === 'admin',
          banned: Boolean(user.banned),
          createdAt: new Date(user.createdAt),
        };
      })
      .filter(
        (account) =>
          needle === '' ||
          account.username.includes(needle) ||
          account.name.toLowerCase().includes(needle),
      )
      .toSorted((a, b) => a.username.localeCompare(b.username));
  };

  const adminPage = async (
    c: Context,
    user: SignedInUser,
    notice?: AdminNotice,
    query = '',
  ) =>
    c.html(
      <AdminPage
        user={user}
        accounts={await listAccounts(c.req.raw.headers, query)}
        query={query}
        notice={notice}
      />,
      notice?.kind === 'error' ? 400 : 200,
    );

  const requireAdmin = async (c: Context): Promise<SignedInUser | Response> => {
    const user = await currentUser(c.req.raw.headers);
    if (!user) {
      return signInFirst(c, '/admin');
    }
    return user.isAdmin ? user : c.text('Réservé aux admins.', 403);
  };

  app.get('/admin', async (c) => {
    const user = await requireAdmin(c);
    return user instanceof Response
      ? user
      : adminPage(c, user, undefined, c.req.query('q') ?? '');
  });

  const usernameOf = async (headers: Headers, userId: string) => {
    const target = (await auth.api.getUser({
      query: { id: userId },
      headers,
    })) as {
      username?: string | null;
    };
    return target.username ?? userId;
  };

  /** Admin form actions: each one renders the list with its outcome. */
  const adminAction = (
    path: string,
    run: (input: {
      headers: Headers;
      form: Record<string, unknown>;
      user: SignedInUser;
    }) => Promise<AdminNotice>,
  ) =>
    app.post(path, sameOrigin, async (c) => {
      const user = await requireAdmin(c);
      if (user instanceof Response) {
        return user;
      }
      const form = (await c.req.parseBody()) as Record<string, unknown>;
      let notice: AdminNotice;
      try {
        notice = await run({ headers: c.req.raw.headers, form, user });
      } catch (error) {
        const code = errorCode(error);
        notice = {
          kind: 'error',
          message:
            code === 'USERNAME_IS_ALREADY_TAKEN' ||
            code === 'USER_ALREADY_EXISTS' ||
            code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL'
              ? 'Un compte existe déjà pour cet identifiant.'
              : `Échec de l'opération${code ? ` (${code})` : ''}.`,
        };
      }
      return adminPage(c, user, notice);
    });

  adminAction('/admin/creer', async ({ headers, form }) => {
    const username = field(form, 'username').trim();
    const name = field(form, 'name').trim();
    if (!isDreadcastId(username) || name === '' || name.length > 80) {
      return {
        kind: 'error',
        message: 'Identifiant de 5 chiffres et nom du perso attendus.',
      };
    }
    const password = generatePassword();
    await auth.api.createUser({
      body: {
        email: placeholderEmail(username),
        password,
        name,
        role: 'user',
        data: { username },
      },
      headers,
    });
    return { kind: 'password', username, password, created: true };
  });

  adminAction('/admin/reinitialiser', async ({ headers, form }) => {
    const userId = field(form, 'userId');
    const password = generatePassword();
    await auth.api.setUserPassword({
      body: { userId, newPassword: password },
      headers,
    });
    // Signs the player out everywhere, apps included (back-channel logout).
    await auth.api.revokeUserSessions({ body: { userId }, headers });
    return {
      kind: 'password',
      username: await usernameOf(headers, userId),
      password,
      created: false,
    };
  });

  adminAction('/admin/desactiver', async ({ headers, form, user }) => {
    const userId = field(form, 'userId');
    if (userId === user.id) {
      return {
        kind: 'error',
        message: 'Impossible de désactiver votre propre compte.',
      };
    }
    await auth.api.banUser({ body: { userId }, headers });
    return {
      kind: 'ok',
      message: `Compte ${await usernameOf(headers, userId)} désactivé, sessions fermées.`,
    };
  });

  adminAction('/admin/reactiver', async ({ headers, form }) => {
    const userId = field(form, 'userId');
    await auth.api.unbanUser({ body: { userId }, headers });
    return {
      kind: 'ok',
      message: `Compte ${await usernameOf(headers, userId)} réactivé.`,
    };
  });

  adminAction('/admin/supprimer', async ({ headers, form, user }) => {
    const userId = field(form, 'userId');
    if (userId === user.id) {
      return {
        kind: 'error',
        message: 'Impossible de supprimer votre propre compte.',
      };
    }
    if (field(form, 'confirm') !== 'yes') {
      return { kind: 'error', message: 'Cochez « sûr » pour confirmer.' };
    }
    const username = await usernameOf(headers, userId);
    await auth.api.revokeUserSessions({ body: { userId }, headers });
    await auth.api.removeUser({ body: { userId }, headers });
    return { kind: 'ok', message: `Compte ${username} supprimé.` };
  });

  return app;
};
