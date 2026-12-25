import { describe, expect, it } from 'vite-plus/test';

import { clientIdOf, NEUTRAL_THEME, themeForClient } from './themes.js';

describe('themeForClient', () => {
  it('dresses an app and its dev client alike', () => {
    expect(themeForClient('dc-simulator').id).toBe('simulator');
    expect(themeForClient('dc-simulator-dev').id).toBe('simulator');
    expect(themeForClient('knx-dev')).toEqual({ id: 'knx', label: 'KNX' });
    expect(themeForClient('deepdive')).toEqual({
      id: 'deepdive',
      label: 'DC DeepDive',
    });
    expect(themeForClient('deepdive-dev').id).toBe('deepdive');
  });

  it('stays neutral for an unknown or look-alike client', () => {
    expect(themeForClient('test app')).toBe(NEUTRAL_THEME);
    expect(themeForClient('knxfoo')).toBe(NEUTRAL_THEME);
    expect(themeForClient(undefined)).toBe(NEUTRAL_THEME);
  });
});

describe('clientIdOf', () => {
  it('reads the client of a signed authorization query', () => {
    expect(clientIdOf('client_id=abc&scope=openid&sig=x')).toBe('abc');
    expect(clientIdOf('sig=x')).toBeNull();
    expect(clientIdOf(undefined)).toBeNull();
  });
});
