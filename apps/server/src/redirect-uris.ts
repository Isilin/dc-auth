/** What a `*` of a registered redirect URI stands for: one DNS label. */
const LABEL = '[a-z0-9-]+';

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * True when `uri` matches a registered pattern whose host holds `*`, such as
 * `https://dreadcast-simulator-*-isilin-team.vercel.app/api/auth/callback`
 * for Vercel previews. Each `*` covers one label (no dot), only in the host;
 * scheme, port and path must match exactly, and the URI may carry no
 * credentials, query or fragment.
 */
export const matchesWildcardRedirect = (
  pattern: string,
  uri: string,
): boolean => {
  const parts = /^(https?:)\/\/([^/?#]+)(\/[^?#]*)?$/.exec(pattern);
  if (!parts) {
    return false;
  }
  const [, protocol, host = '', path = '/'] = parts;
  if (!host.includes('*') || path.includes('*')) {
    return false;
  }

  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.username || url.password || url.search || url.hash) {
    return false;
  }

  const hostPattern = new RegExp(
    `^${host.split('*').map(escapeRegExp).join(LABEL)}$`,
  );
  return (
    url.protocol === protocol &&
    hostPattern.test(url.host) &&
    url.pathname === path
  );
};

/**
 * Exact matching (Better Auth's own result) first, then the wildcard
 * patterns registered for the client: its redirect URIs at sign-in, its
 * post-logout redirect URIs at the end-session endpoint (patched plugin). Only trusted clients exist (created by
 * the admin CLI), so a pattern is always one of ours.
 */
export const validateRedirectUri = (
  uri: string,
  registeredUris: ReadonlyArray<string>,
  defaultResult: boolean,
): boolean =>
  defaultResult ||
  registeredUris.some((pattern) => matchesWildcardRedirect(pattern, uri));

/** Local development of the apps (`vp dev` on localhost). */
export const allowLocalhost = (url: URL): boolean =>
  url.hostname === 'localhost';
