import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';

import { asAdmin } from '../apps/server/src/commands.js';
import {
  createDcAuth,
  memorySessionStore,
  type Identity,
} from '../packages/client/src/index.js';
import {
  createAccount,
  hiddenField,
  ISSUER,
  makeBrowser,
  makeNetwork,
  registerTestClient,
  startDcAuth,
  type DcAuthServer,
} from './harness.js';

const APP = 'https://app.test';
const PASSWORD = 'mot-de-passe-du-joueur';

interface AppUser {
  readonly id: string;
  readonly dreadcastId: string;
  readonly name: string;
}

/** An app signing in through dc-auth, as dc-simulator or knx would. */
const makeClientApp = async (
  server: DcAuthServer,
  network: ReturnType<typeof makeNetwork>,
  origin = APP,
  registered?: { clientId: string; clientSecret: string },
) => {
  const { clientId, clientSecret } =
    registered ?? (await registerTestClient(server.auth, origin));
  const users = new Map<string, AppUser>();
  const dcAuth = createDcAuth<AppUser>({
    issuer: ISSUER,
    clientId,
    clientSecret,
    secret: 'client-app-secret-client-app-secret-01',
    sessions: memorySessionStore(),
    onLogin: async (identity: Identity) => {
      const id = `local-${identity.dreadcastId}`;
      users.set(id, {
        id,
        dreadcastId: identity.dreadcastId,
        name: identity.name,
      });
      return id;
    },
    loadUser: async (id) => users.get(id) ?? null,
    fetch: (url, init) => network.fetch(url, init as RequestInit),
  });
  const app = new Hono();
  app.route('/', dcAuth.routes);
  app.get('/api/me', dcAuth.requireUser, (c) => c.json(c.var.user));
  app.get('/', (c) => c.text('accueil'));
  app.get('/tableau', (c) => c.text('tableau'));
  network.route(origin, (request) => app.fetch(request));
  return { clientId };
};

describe('sign-in through dc-auth', () => {
  let server: DcAuthServer;
  const network = makeNetwork();

  beforeAll(async () => {
    server = await startDcAuth();
    network.route('https://dc-auth.test', server.fetch);
    // dc-auth delivers back-channel logouts with the global fetch.
    vi.stubGlobal('fetch', network.fetch);
    await createAccount(server.auth, '00001', 'mot-de-passe-admin', 'admin');
    await createAccount(server.auth, '12345', PASSWORD);
    await makeClientApp(server, network);
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await server.close();
  });

  const signIn = async (
    browser: ReturnType<typeof makeBrowser>,
    username = '12345',
    password = PASSWORD,
  ) => {
    const login = await browser.get(`${APP}/api/auth/login?return=/tableau`);
    expect(login.url.pathname).toBe('/connexion');
    const html = await login.response.text();
    const oauthQuery = hiddenField(html, 'oauth_query');
    expect(oauthQuery).toContain('sig=');
    return browser.submit('https://dc-auth.test/connexion', {
      username,
      password,
      oauth_query: oauthQuery ?? '',
    });
  };

  it('signs in and opens a session in the app', async () => {
    const browser = makeBrowser(network);
    const result = await signIn(browser);

    expect(result.url.href).toBe(`${APP}/tableau`);
    expect(await result.response.text()).toBe('tableau');
    const me = await (await browser.get(`${APP}/api/me`)).response.json();
    expect(me).toEqual({
      id: 'local-12345',
      dreadcastId: '12345',
      name: 'Perso 12345',
    });
  });

  it('stays neutral for an app without a look of its own', async () => {
    const login = await makeBrowser(network).get(
      `${APP}/api/auth/login?return=/tableau`,
    );
    const html = await login.response.text();
    expect(html).toContain('data-app="neutral"');
    expect(html).toContain('identifiant de votre personnage');
  });

  it('dresses the sign-in in the colours of the app it came from', async () => {
    const SIMULATOR = 'https://simulator.test';
    const registered = await registerTestClient(server.auth, SIMULATOR, {
      name: 'dc-simulator-dev',
    });
    await makeClientApp(server, network, SIMULATOR, registered);

    const browser = makeBrowser(network, '198.51.100.40');
    const login = await browser.get(
      `${SIMULATOR}/api/auth/login?return=/tableau`,
    );
    const html = await login.response.text();
    expect(html).toContain('data-app="simulator"');
    expect(html).toContain('<strong>Dreadcast Simulator</strong>');

    // A failed attempt keeps the app's look.
    const failed = await browser.submit('https://dc-auth.test/connexion', {
      // An id of its own: failures count per account too.
      username: '99998',
      password: 'pas-le-bon',
      oauth_query: hiddenField(html, 'oauth_query') ?? '',
    });
    expect(await failed.response.text()).toContain('data-app="simulator"');
  });

  it('refuses a wrong password, then rate limits', async () => {
    const browser = makeBrowser(network, '198.51.100.1');
    const wrong = await signIn(browser, '12345', 'pas-le-bon-mot');
    expect(wrong.response.status).toBe(401);
    expect(await wrong.response.text()).toContain('Identifiants invalides.');

    let last = wrong;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      last = await browser.submit('https://dc-auth.test/connexion', {
        username: '12345',
        password: 'encore-faux-encore',
      });
    }
    expect(last.response.status).toBe(429);
  });

  it('blocks an account after 10 failures, whatever the IP', async () => {
    await createAccount(server.auth, '22222', PASSWORD);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const browser = makeBrowser(network, `192.0.2.${attempt + 10}`);
      const result = await browser.submit('https://dc-auth.test/connexion', {
        username: '22222',
        password: 'pas-le-bon-mot',
      });
      expect(result.response.status).toBe(401);
    }
    const fresh = makeBrowser(network, '192.0.2.99');
    const blocked = await fresh.submit('https://dc-auth.test/connexion', {
      username: '22222',
      password: PASSWORD,
    });
    expect(blocked.response.status).toBe(429);
  });

  it('signs the app out when the admin resets the password', async () => {
    const userId = await createAccount(server.auth, '33333', PASSWORD);
    const browser = makeBrowser(network, '198.51.100.33');
    await signIn(browser, '33333');
    expect((await browser.get(`${APP}/api/me`)).response.status).toBe(200);

    // What the admin page does on « Réinitialiser ».
    await asAdmin(server.auth, async (headers) => {
      await server.auth.api.setUserPassword({
        body: { userId, newPassword: 'nouveau-mot-de-passe' },
        headers,
      });
      await server.auth.api.revokeUserSessions({ body: { userId }, headers });
    });

    await vi.waitFor(async () => {
      expect((await browser.get(`${APP}/api/me`)).response.status).toBe(401);
    });
  });

  it('refuses a banned account', async () => {
    const userId = await createAccount(server.auth, '44444', PASSWORD);
    await asAdmin(server.auth, (headers) =>
      server.auth.api.banUser({ body: { userId }, headers }),
    );
    const browser = makeBrowser(network, '198.51.100.44');
    const result = await signIn(browser, '44444');
    expect(result.response.status).toBe(401);
    expect(await result.response.text()).toContain('Ce compte est désactivé.');
  });

  it('signs out of the app and of dc-auth', async () => {
    await createAccount(server.auth, '55555', PASSWORD);
    const browser = makeBrowser(network, '198.51.100.55');
    await signIn(browser, '55555');

    const logout = await browser.post(`${APP}/api/auth/logout`);
    const { endSessionUrl } = (await logout.json()) as {
      endSessionUrl: string;
    };
    expect(endSessionUrl.startsWith(`${ISSUER}/oauth2/end-session`)).toBe(true);
    const end = await browser.get(endSessionUrl);
    expect(end.url.href).toBe(`${APP}/`);

    expect((await browser.get(`${APP}/api/me`)).response.status).toBe(401);
    // dc-auth's own session is gone: signing in asks for the password again.
    const again = await browser.get(`${APP}/api/auth/login?return=/tableau`);
    expect(again.url.pathname).toBe('/connexion');
  });

  describe('wildcard redirects (Vercel previews)', () => {
    const PREVIEW = 'https://app-git-feature-isilin-team.vercel.app';
    const NOT_REGISTERED =
      'The requested post-logout redirect was not registered.';
    let previewClientId = '';

    beforeAll(async () => {
      // Sign-in and post-logout URIs both registered as patterns.
      const registered = await registerTestClient(server.auth, PREVIEW, {
        redirectOrigin: 'https://app-*-isilin-team.vercel.app',
      });
      previewClientId = registered.clientId;
      await makeClientApp(server, network, PREVIEW, registered);
    });

    const signInOnPreview = async (dreadcastId: string, ip: string) => {
      await createAccount(server.auth, dreadcastId, PASSWORD);
      const browser = makeBrowser(network, ip);
      const login = await browser.get(
        `${PREVIEW}/api/auth/login?return=/tableau`,
      );
      const oauthQuery = hiddenField(
        await login.response.text(),
        'oauth_query',
      );
      const result = await browser.submit('https://dc-auth.test/connexion', {
        username: dreadcastId,
        password: PASSWORD,
        oauth_query: oauthQuery ?? '',
      });
      return { browser, result };
    };

    const endSessionUrlOf = async (browser: ReturnType<typeof makeBrowser>) => {
      const logout = await browser.post(`${PREVIEW}/api/auth/logout`);
      const { endSessionUrl } = (await logout.json()) as {
        endSessionUrl: string;
      };
      return new URL(endSessionUrl);
    };

    it('accepts the preview hosts of a wildcard redirect', async () => {
      const { result } = await signInOnPreview('66666', '198.51.100.66');
      expect(result.url.href).toBe(`${PREVIEW}/tableau`);
    });

    it('signs out back to the preview host', async () => {
      const { browser } = await signInOnPreview('66667', '198.51.100.67');
      const endSessionUrl = await endSessionUrlOf(browser);
      expect(endSessionUrl.searchParams.get('post_logout_redirect_uri')).toBe(
        `${PREVIEW}/`,
      );

      const end = await browser.get(endSessionUrl.href);
      expect(end.url.href).toBe(`${PREVIEW}/`);
      const again = await browser.get(
        `${PREVIEW}/api/auth/login?return=/tableau`,
      );
      expect(again.url.pathname).toBe('/connexion');
    });

    it('signs out back to the preview host after the confirmation', async () => {
      // No id_token_hint (the app session is gone): dc-auth asks first.
      const { browser } = await signInOnPreview('66668', '198.51.100.68');
      const endSessionUrl = new URL(`${ISSUER}/oauth2/end-session`);
      endSessionUrl.searchParams.set('client_id', previewClientId);
      endSessionUrl.searchParams.set('post_logout_redirect_uri', `${PREVIEW}/`);

      const confirmation = await browser.get(endSessionUrl.href);
      const html = await confirmation.response.text();
      expect(html).toContain('Confirm logout');
      const action = /action="([^"]+)"/.exec(html)?.[1] ?? '';
      const end = await browser.submit(action, { action: 'confirm' });
      expect(end.url.href).toBe(`${PREVIEW}/`);
    });

    it.each([
      ['another host', 'https://evil.test/', '77771'],
      [
        'two labels for the *',
        'https://app-git-a.b-isilin-team.vercel.app/',
        '77772',
      ],
      ['another path', `${PREVIEW}/autre`, '77773'],
    ])(
      'refuses a post-logout redirect to %s',
      async (_case, foreign, dreadcastId) => {
        const { browser } = await signInOnPreview(
          dreadcastId,
          `198.51.100.${dreadcastId.slice(-1)}7`,
        );
        const endSessionUrl = await endSessionUrlOf(browser);
        endSessionUrl.searchParams.set('post_logout_redirect_uri', foreign);

        const end = await browser.get(endSessionUrl.href);
        expect(end.url.origin).toBe('https://dc-auth.test');
        expect(await end.response.text()).toContain(NOT_REGISTERED);
      },
    );
  });
});
