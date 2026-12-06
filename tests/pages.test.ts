import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';

import { importAccounts, runCommand } from '../apps/server/src/commands.js';
import { hashPassword } from '../apps/server/src/passwords.js';
import {
  createAccount,
  DC_AUTH,
  makeBrowser,
  makeNetwork,
  startDcAuth,
  type DcAuthServer,
} from './harness.js';

const ADMIN_PASSWORD = 'mot-de-passe-admin';

/** Text of the generated password shown once on the admin page. */
const shownPassword = (html: string) =>
  /<span class="secret">([^<]+)<\/span>/.exec(html)?.[1];

describe('dc-auth pages', () => {
  let server: DcAuthServer;
  const network = makeNetwork();

  beforeAll(async () => {
    server = await startDcAuth();
    network.route(DC_AUTH, server.fetch);
    await createAccount(server.auth, '00001', ADMIN_PASSWORD, 'admin');
  });

  afterAll(async () => {
    await server.close();
  });

  const signedIn = async (username: string, password: string, ip: string) => {
    const browser = makeBrowser(network, ip);
    const result = await browser.submit(`${DC_AUTH}/connexion`, {
      username,
      password,
      retour: '/compte',
    });
    expect(result.url.pathname).toBe('/compte');
    return browser;
  };

  it('answers the health check', async () => {
    const response = await server.fetch(new Request(`${DC_AUTH}/health`));
    expect(response.status).toBe(200);
  });

  it('sends anonymous visitors to the sign-in page', async () => {
    const browser = makeBrowser(network, '198.51.100.200');
    const result = await browser.get(`${DC_AUTH}/admin`);
    expect(result.url.pathname).toBe('/connexion');
    expect(result.url.searchParams.get('retour')).toBe('/admin');
  });

  it('refuses forms posted from another site', async () => {
    const response = await server.fetch(
      new Request(`${DC_AUTH}/connexion`, {
        method: 'POST',
        headers: {
          origin: 'https://evil.test',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: 'username=00001&password=x',
      }),
    );
    expect(response.status).toBe(403);
  });

  it('lets the admin create, reset, disable and delete accounts', async () => {
    const admin = await signedIn('00001', ADMIN_PASSWORD, '198.51.100.201');

    const created = await admin.submit(`${DC_AUTH}/admin/creer`, {
      username: '77777',
      name: 'Jane Doe',
    });
    const createdHtml = await created.response.text();
    expect(createdHtml).toContain('Compte créé');
    const firstPassword = shownPassword(createdHtml);
    expect(firstPassword).toHaveLength(16);
    expect(createdHtml).toContain('Jane Doe');

    // The player signs in with it.
    await signedIn('77777', firstPassword ?? '', '198.51.100.202');

    const listed = await (
      await admin.get(`${DC_AUTH}/admin?q=jane`)
    ).response.text();
    const userId = /name="userId" value="([^"]+)"/.exec(listed)?.[1] ?? '';
    expect(userId).not.toBe('');

    const reset = await admin.submit(`${DC_AUTH}/admin/reinitialiser`, {
      userId,
    });
    const secondPassword = shownPassword(await reset.response.text());
    expect(secondPassword).toBeDefined();
    expect(secondPassword).not.toBe(firstPassword);
    await signedIn('77777', secondPassword ?? '', '198.51.100.203');

    const duplicate = await admin.submit(`${DC_AUTH}/admin/creer`, {
      username: '77777',
      name: 'Autre',
    });
    expect(await duplicate.response.text()).toContain('Un compte existe déjà');

    const disabled = await admin.submit(`${DC_AUTH}/admin/desactiver`, {
      userId,
    });
    expect(await disabled.response.text()).toContain('désactivé');

    const unconfirmed = await admin.submit(`${DC_AUTH}/admin/supprimer`, {
      userId,
    });
    expect(await unconfirmed.response.text()).toContain('Cochez « sûr »');
    const deleted = await admin.submit(`${DC_AUTH}/admin/supprimer`, {
      userId,
      confirm: 'yes',
    });
    expect(await deleted.response.text()).toContain('Compte 77777 supprimé.');
  });

  it('keeps players out of the admin page', async () => {
    await createAccount(server.auth, '88888', 'mot-de-passe-joueur');
    const player = await signedIn(
      '88888',
      'mot-de-passe-joueur',
      '198.51.100.204',
    );
    const result = await player.get(`${DC_AUTH}/admin`);
    expect(result.response.status).toBe(403);
  });

  it('lets a player change their password', async () => {
    await createAccount(server.auth, '99999', 'ancien-mot-de-passe');
    const player = await signedIn(
      '99999',
      'ancien-mot-de-passe',
      '198.51.100.205',
    );

    const mismatch = await player.submit(`${DC_AUTH}/compte`, {
      current: 'ancien-mot-de-passe',
      next: 'nouveau-mot-de-passe',
      confirm: 'autre-chose-encore',
    });
    expect(await mismatch.response.text()).toContain('diffèrent');

    const wrong = await player.submit(`${DC_AUTH}/compte`, {
      current: 'pas-le-bon',
      next: 'nouveau-mot-de-passe',
      confirm: 'nouveau-mot-de-passe',
    });
    expect(await wrong.response.text()).toContain(
      'Mot de passe actuel incorrect.',
    );

    const changed = await player.submit(`${DC_AUTH}/compte`, {
      current: 'ancien-mot-de-passe',
      next: 'nouveau-mot-de-passe',
      confirm: 'nouveau-mot-de-passe',
    });
    expect(await changed.response.text()).toContain('Mot de passe changé.');
    await signedIn('99999', 'nouveau-mot-de-passe', '198.51.100.206');
  });

  it('imports accounts with their bcrypt hashes', async () => {
    // A Supabase-era prefix ($2a$), as Dreadcast Simulator keeps its hashes.
    const hash = (await hashPassword('mot-de-passe-importe')).replace(
      /^\$2b\$/,
      '$2a$',
    );
    await importAccounts(server.auth, [
      { username: '10101', name: 'Importé', passwordHash: hash },
    ]);
    await signedIn('10101', 'mot-de-passe-importe', '198.51.100.207');
  });

  it('creates accounts and resets passwords from the CLI', async () => {
    const created = await runCommand(
      server.auth,
      ['user:create', '20202', 'Perso', 'du', 'CLI'],
      async () => '',
    );
    const password = created.join('\n').match(/Password: (\S+)/)?.[1] ?? '';
    await signedIn('20202', password, '198.51.100.208');

    const reset = await runCommand(
      server.auth,
      ['user:password', '20202'],
      async () => '',
    );
    const next =
      reset.join('\n').match(/New password for 20202: (\S+)/)?.[1] ?? '';
    expect(next).not.toBe(password);
    await signedIn('20202', next, '198.51.100.209');

    const clients = await runCommand(
      server.auth,
      [
        'client:create',
        'knx',
        '--redirect',
        'https://knx.isilinbn.fr/api/auth/callback',
        '--post-logout',
        'https://knx.isilinbn.fr/',
        '--backchannel',
        'https://knx.isilinbn.fr/api/auth/backchannel-logout',
      ],
      async () => '',
    );
    expect(clients.join('\n')).toMatch(/Client secret \(shown once\): \S{20,}/);

    // Only a redirect URI: no post-logout list sent.
    const minimal = await runCommand(
      server.auth,
      ['client:create', 'minimal', '--redirect', 'https://app.example/cb'],
      async () => '',
    );
    expect(minimal.join('\n')).toContain('Client minimal registered.');
    const listed = await runCommand(
      server.auth,
      ['client:list'],
      async () => '',
    );
    expect(listed.join('\n')).toContain(
      'https://knx.isilinbn.fr/api/auth/callback',
    );
  });
});
