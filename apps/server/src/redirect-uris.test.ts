import { describe, expect, it } from 'vite-plus/test';

import {
  matchesWildcardRedirect,
  validateRedirectUri,
} from './redirect-uris.js';

const PATTERN = 'https://knx-*-isilin-team.vercel.app/api/auth/callback';

describe('wildcard redirect URIs', () => {
  it('accepts a preview host', () => {
    expect(
      matchesWildcardRedirect(
        PATTERN,
        'https://knx-git-feature-x-isilin-team.vercel.app/api/auth/callback',
      ),
    ).toBe(true);
  });

  it.each([
    [
      'another domain',
      'https://knx-a-isilin-team.vercel.app.evil.test/api/auth/callback',
    ],
    [
      'a dot in the label',
      'https://knx-a.b-isilin-team.vercel.app/api/auth/callback',
    ],
    ['another path', 'https://knx-a-isilin-team.vercel.app/api/auth/other'],
    ['a query', 'https://knx-a-isilin-team.vercel.app/api/auth/callback?x=1'],
    ['a fragment', 'https://knx-a-isilin-team.vercel.app/api/auth/callback#x'],
    ['http', 'http://knx-a-isilin-team.vercel.app/api/auth/callback'],
    [
      'credentials',
      'https://u:p@knx-a-isilin-team.vercel.app/api/auth/callback',
    ],
    ['a port', 'https://knx-a-isilin-team.vercel.app:8443/api/auth/callback'],
    ['an empty label', 'https://knx--isilin-team.vercel.app/api/auth/callback'],
  ])('refuses %s', (_, uri) => {
    expect(matchesWildcardRedirect(PATTERN, uri)).toBe(false);
  });

  it('ignores patterns without a wildcard host', () => {
    expect(
      matchesWildcardRedirect(
        'https://knx.isilinbn.fr/api/auth/callback',
        'https://knx.isilinbn.fr/api/auth/callback',
      ),
    ).toBe(false);
    expect(
      matchesWildcardRedirect(
        'https://knx.isilinbn.fr/api/*/callback',
        'https://knx.isilinbn.fr/api/auth/callback',
      ),
    ).toBe(false);
  });

  it('keeps Better Auth exact matching first', () => {
    expect(
      validateRedirectUri('https://a.test/cb', ['https://a.test/cb'], true),
    ).toBe(true);
    expect(
      validateRedirectUri('https://b.test/cb', ['https://a.test/cb'], false),
    ).toBe(false);
  });
});
