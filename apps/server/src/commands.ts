import { serializeSignedCookie } from 'better-call';

import type { Auth } from './auth.js';
import { isDreadcastId, placeholderEmail } from './identity.js';
import { generatePassword } from './passwords.js';

// Operator tasks, run in the container: `node dist/cli.js <command>`. They
// call Better Auth as the server, without a session.

export const USAGE = `Usage: node dist/cli.js <command>

  admin:create <id> <name>       Creates an admin account, prints its password
  user:create <id> <name>        Creates a player account, prints its password
  user:password <id>             New password (printed), signs every session out
  user:import <file.json>        Imports accounts with their bcrypt hashes:
                                 [{ "username", "name", "passwordHash" }]
  client:create <name> --redirect <uri> [--redirect <uri>...]
                [--post-logout <uri>...] [--backchannel <uri>]
                                 Registers an app (OpenID Connect client),
                                 prints its client id and secret. A * in
                                 the host of a --redirect or --post-logout
                                 URI stands for one DNS label (previews)
  client:list                    Lists the registered apps`;

export interface ImportedAccount {
  readonly username: string;
  readonly name: string;
  readonly passwordHash: string;
}

const assertId = (value: string | undefined): string => {
  if (!value || !isDreadcastId(value)) {
    throw new Error('A 5-digit Dreadcast id is expected.');
  }
  return value;
};

const assertName = (value: string | undefined): string => {
  const name = value?.trim() ?? '';
  if (name === '' || name.length > 80) {
    throw new Error('A character name (1 to 80 characters) is expected.');
  }
  return name;
};

const createAccount = async (
  auth: Auth,
  role: 'admin' | 'user',
  [id, ...nameParts]: ReadonlyArray<string>,
) => {
  const username = assertId(id);
  const name = assertName(nameParts.join(' '));
  const password = generatePassword();
  const { user } = await auth.api.createUser({
    body: {
      email: placeholderEmail(username),
      password,
      name,
      role,
      data: { username },
    },
  });
  return [
    `Account ${username} (${name}) created: ${user.id}.`,
    `Password: ${password}`,
  ];
};

const findUserId = async (auth: Auth, username: string): Promise<string> => {
  const context = await auth.$context;
  const user = await context.adapter.findOne<{ id: string }>({
    model: 'user',
    where: [{ field: 'username', value: username }],
  });
  if (!user) {
    throw new Error(`No account ${username}.`);
  }
  return user.id;
};

const resetPassword = async (auth: Auth, id: string | undefined) => {
  const username = assertId(id);
  const userId = await findUserId(auth, username);
  const context = await auth.$context;
  const password = generatePassword();
  await context.internalAdapter.updatePassword(
    userId,
    await context.password.hash(password),
  );
  await context.internalAdapter.deleteUserSessions(userId);
  return [`New password for ${username}: ${password}`, 'Sessions signed out.'];
};

const parseImport = (text: string): ReadonlyArray<ImportedAccount> => {
  const data: unknown = JSON.parse(text);
  if (!Array.isArray(data)) {
    throw new Error('A JSON array of accounts is expected.');
  }
  return data.map((entry: unknown, index) => {
    const { username, name, passwordHash } = (entry ?? {}) as Record<
      string,
      unknown
    >;
    if (
      typeof username !== 'string' ||
      !isDreadcastId(username) ||
      typeof name !== 'string' ||
      typeof passwordHash !== 'string' ||
      !/^\$2[aby]\$\d{2}\$/.test(passwordHash)
    ) {
      throw new Error(
        `Entry ${index}: username (5 digits), name, bcrypt passwordHash expected.`,
      );
    }
    return { username, name: assertName(name), passwordHash };
  });
};

/** Accounts from another app, passwords unchanged (bcrypt hashes). */
export const importAccounts = async (
  auth: Auth,
  accounts: ReadonlyArray<ImportedAccount>,
): Promise<ReadonlyArray<string>> => {
  const context = await auth.$context;
  const lines: Array<string> = [];
  for (const account of accounts) {
    const user = await context.internalAdapter.createUser(
      {
        email: placeholderEmail(account.username),
        name: account.name,
        emailVerified: false,
        username: account.username,
        role: 'user',
      },
      { method: 'admin' },
    );
    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: 'credential',
      accountId: user.id,
      password: account.passwordHash,
    });
    lines.push(`Imported ${account.username} (${account.name}): ${user.id}.`);
  }
  return lines;
};

/**
 * Runs `work` with the headers of a short-lived session of an admin: the
 * OAuth provider only registers clients for a signed-in admin, even when
 * called by the server itself. The session is deleted afterwards.
 */
export const asAdmin = async <A>(
  auth: Auth,
  work: (headers: Headers) => Promise<A>,
): Promise<A> => {
  const context = await auth.$context;
  const admin = await context.adapter.findOne<{ id: string }>({
    model: 'user',
    where: [{ field: 'role', value: 'admin' }],
  });
  if (!admin) {
    throw new Error('No admin account: run admin:create first.');
  }
  const session = await context.internalAdapter.createSession(admin.id, true);
  try {
    const cookie = await serializeSignedCookie(
      context.authCookies.sessionToken.name,
      session.token,
      context.secret,
    );
    return await work(new Headers({ cookie: cookie.split(';')[0] ?? '' }));
  } finally {
    await context.internalAdapter.deleteSession(session.token);
  }
};

const optionValues = (args: ReadonlyArray<string>, option: string) =>
  args.flatMap((arg, index) =>
    arg === option && args[index + 1] ? [args[index + 1] as string] : [],
  );

export interface ClientRegistration {
  readonly name: string;
  readonly redirectUris: ReadonlyArray<string>;
  readonly postLogoutRedirectUris?: ReadonlyArray<string>;
  readonly backchannelLogoutUri?: string;
}

/**
 * Registers a Dreadcast tool: confidential client (secret), code flow only,
 * no consent screen (first-party), allowed to end dc-auth's session.
 */
export const registerClient = (auth: Auth, client: ClientRegistration) =>
  asAdmin(auth, (headers) =>
    auth.api.adminCreateOAuthClient({
      body: {
        client_name: client.name,
        redirect_uris: [...client.redirectUris],
        // Better Auth refuses an empty list: left out when there is none.
        ...(client.postLogoutRedirectUris?.length
          ? { post_logout_redirect_uris: [...client.postLogoutRedirectUris] }
          : {}),
        ...(client.backchannelLogoutUri
          ? { backchannel_logout_uri: client.backchannelLogoutUri }
          : {}),
        token_endpoint_auth_method: 'client_secret_basic',
        grant_types: ['authorization_code'],
        response_types: ['code'],
        scope: 'openid profile',
        skip_consent: true,
        enable_end_session: true,
      },
      headers,
    }),
  );

const createClient = async (auth: Auth, args: ReadonlyArray<string>) => {
  const [name] = args;
  const redirects = optionValues(args, '--redirect');
  if (!name || name.startsWith('--') || redirects.length === 0) {
    throw new Error('client:create <name> --redirect <uri> is expected.');
  }
  const [backchannel] = optionValues(args, '--backchannel');
  const client = await registerClient(auth, {
    name,
    redirectUris: redirects,
    postLogoutRedirectUris: optionValues(args, '--post-logout'),
    backchannelLogoutUri: backchannel,
  });
  return [
    `Client ${name} registered.`,
    `Client id: ${client.client_id}`,
    `Client secret (shown once): ${client.client_secret ?? '(none)'}`,
  ];
};

const listClients = async (auth: Auth) => {
  const context = await auth.$context;
  const clients = await context.adapter.findMany<{
    clientId: string;
    name?: string | null;
    redirectUris: ReadonlyArray<string>;
    backchannelLogoutUri?: string | null;
  }>({ model: 'oauthClient' });
  return clients.length === 0
    ? ['No client.']
    : clients.map(
        (client) =>
          `${client.clientId}  ${client.name ?? ''}  ${client.redirectUris.join(' ')}${
            client.backchannelLogoutUri
              ? `  backchannel=${client.backchannelLogoutUri}`
              : ''
          }`,
      );
};

export const runCommand = async (
  auth: Auth,
  [command, ...args]: ReadonlyArray<string>,
  readText: (path: string) => Promise<string>,
): Promise<ReadonlyArray<string>> => {
  switch (command) {
    case 'admin:create':
      return createAccount(auth, 'admin', args);
    case 'user:create':
      return createAccount(auth, 'user', args);
    case 'user:password':
      return resetPassword(auth, args[0]);
    case 'user:import': {
      if (!args[0]) {
        throw new Error('user:import <file.json> is expected.');
      }
      return importAccounts(auth, parseImport(await readText(args[0])));
    }
    case 'client:create':
      return createClient(auth, args);
    case 'client:list':
      return listClients(auth);
    default:
      return [USAGE];
  }
};
