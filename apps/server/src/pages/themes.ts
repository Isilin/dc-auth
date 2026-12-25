/**
 * Look of the pages, chosen by the app that sent the visitor: the sign-in
 * page of an app's authorization request wears that app's colours and names
 * it, so leaving the app for dc-auth does not feel like landing elsewhere.
 */
export type AppThemeId = 'neutral' | 'simulator' | 'knx' | 'deepdive';

export interface AppTheme {
  readonly id: AppThemeId;
  /** Name of the app the visitor came from, null when there is none. */
  readonly label: string | null;
}

export const NEUTRAL_THEME: AppTheme = { id: 'neutral', label: null };

/**
 * OIDC client name → theme. A client matches its prefix exactly or followed
 * by a dash, so an app's "dev" client (`dc-simulator-dev`) looks the same as
 * its production one.
 */
const APP_THEMES: ReadonlyArray<{ prefix: string; theme: AppTheme }> = [
  {
    prefix: 'dc-simulator',
    theme: { id: 'simulator', label: 'Dreadcast Simulator' },
  },
  { prefix: 'knx', theme: { id: 'knx', label: 'KNX' } },
  { prefix: 'deepdive', theme: { id: 'deepdive', label: 'DC DeepDive' } },
];

export const themeForClient = (name: string | null | undefined): AppTheme =>
  APP_THEMES.find(
    ({ prefix }) => name === prefix || name?.startsWith(`${prefix}-`),
  )?.theme ?? NEUTRAL_THEME;

/** The `client_id` of an authorization request's signed query. */
export const clientIdOf = (oauthQuery: string | undefined): string | null =>
  oauthQuery ? new URLSearchParams(oauthQuery).get('client_id') : null;
