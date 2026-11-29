import { EncryptJWT, jwtDecrypt } from 'jose';

// Web Crypto only: runs on Node and on Vercel functions alike.

const encoder = new TextEncoder();

const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

/** 32 random bytes: a session token as given to the browser. */
export const randomToken = (): string =>
  toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

/** sha256 of a session token, hex: what the store keeps. */
export const hashToken = async (token: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token));
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
};

const keyOf = async (secret: string): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(secret)));

/** Encrypts a small payload for a cookie (JWE, dir + A256GCM). */
export const seal = async (
  payload: Record<string, unknown>,
  secret: string,
  maxAgeSeconds: number,
): Promise<string> =>
  new EncryptJWT(payload)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime(`${maxAgeSeconds}s`)
    .encrypt(await keyOf(secret));

/** The payload of `seal`, or null when tampered with or expired. */
export const unseal = async (
  value: string,
  secret: string,
): Promise<Record<string, unknown> | null> => {
  try {
    const { payload } = await jwtDecrypt(value, await keyOf(secret));
    return payload;
  } catch {
    return null;
  }
};
