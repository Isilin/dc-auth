import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

/**
 * bcrypt, like Dreadcast Simulator before dc-auth: its hashes ($2a$ from the
 * Supabase era, $2b$ since) are imported unchanged and keep working.
 */
const BCRYPT_COST = 12;

export const MIN_PASSWORD_LENGTH = 10;
/** bcrypt only reads the first 72 bytes: longer passwords are refused. */
export const MAX_PASSWORD_LENGTH = 72;

export const hashPassword = (password: string): Promise<string> =>
  bcrypt.hash(password, BCRYPT_COST);

export const verifyPassword = ({
  hash,
  password,
}: {
  hash: string;
  password: string;
}): Promise<boolean> => bcrypt.compare(password, hash);

/** Given once to the player, who may change it afterwards (16 characters). */
export const generatePassword = (): string =>
  randomBytes(12).toString('base64url');
