type Env = Readonly<Record<string, string | undefined>>;

const required = (env: Env, name: string): string => {
  const value = env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}`);
  }
  return value;
};

/**
 * A postgres:// URL, checked at startup: any other URL would leave
 * connections hanging. Errors never show the password.
 */
const parsePostgresUrl = (name: string, value: string): URL => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new Error(
      `${name} must be a postgres:// URL, got ${url.protocol}//${url.host}`,
    );
  }
  return url;
};

/**
 * `sslmode=require` as libpq means it (encrypted, certificate not checked):
 * node-postgres would check the certificate otherwise.
 */
const withLibpqSslModes = (url: URL): string => {
  if (
    url.searchParams.get('sslmode') === 'require' &&
    !url.searchParams.has('uselibpqcompat')
  ) {
    url.searchParams.set('uselibpqcompat', 'true');
  }
  return url.toString();
};

export interface DatabaseConfig {
  readonly url: string;
  /** Connections of the pool (DATABASE_POOL_MAX, 10 by default). */
  readonly poolMax: number;
}

export const readDatabaseConfig = (env: Env = process.env): DatabaseConfig => {
  const poolMax = Number(env.DATABASE_POOL_MAX ?? 10);
  if (!Number.isInteger(poolMax) || poolMax < 1) {
    throw new Error('DATABASE_POOL_MAX must be a positive integer');
  }
  const url = parsePostgresUrl('DATABASE_URL', required(env, 'DATABASE_URL'));
  return { url: withLibpqSslModes(url), poolMax };
};

export interface AuthConfig {
  /** BETTER_AUTH_URL: public address, https://dc-auth.isilinbn.fr in prod. */
  readonly baseURL: string;
  /** BETTER_AUTH_SECRET: 32 characters at least. */
  readonly secret: string;
  /** TRUSTED_PROXIES: comma-separated addresses or CIDR ranges of Traefik. */
  readonly trustedProxies: ReadonlyArray<string>;
}

export const readAuthConfig = (env: Env = process.env): AuthConfig => {
  const baseURL = required(env, 'BETTER_AUTH_URL');
  const url = new URL(baseURL);
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error('BETTER_AUTH_URL must be an origin, without path');
  }
  const secret = required(env, 'BETTER_AUTH_SECRET');
  if (secret.length < 32) {
    throw new Error('BETTER_AUTH_SECRET must hold 32 characters at least');
  }
  const trustedProxies = (env.TRUSTED_PROXIES ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return { baseURL: url.origin, secret, trustedProxies };
};
