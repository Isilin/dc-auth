import { Layout, Notice } from './layout.js';
import { NEUTRAL_THEME, type AppTheme } from './themes.js';

/**
 * Sign-in form. `oauthQuery` is the signed query an app's authorization
 * request brought here: posted back, it resumes that request once signed in.
 */
export const ConnexionPage = ({
  oauthQuery,
  returnTo,
  username = '',
  error,
  theme = NEUTRAL_THEME,
}: {
  oauthQuery?: string;
  returnTo?: string;
  username?: string;
  error?: string;
  /** Look and name of the app whose authorization request led here. */
  theme?: AppTheme;
}) => (
  <Layout title="Connexion" narrow theme={theme}>
    <h1>Connexion</h1>
    {theme.label ? (
      <p class="lead">
        Pour continuer vers <strong>{theme.label}</strong>, avec l'identifiant
        de votre personnage Dreadcast : le même compte sert à tous les outils
        Dreadcast.
      </p>
    ) : (
      <p class="lead">Avec l'identifiant de votre personnage Dreadcast.</p>
    )}
    {error ? <Notice kind="error">{error}</Notice> : null}
    <form method="post" action="/connexion" class="stack">
      {oauthQuery ? (
        <input type="hidden" name="oauth_query" value={oauthQuery} />
      ) : null}
      {returnTo ? <input type="hidden" name="retour" value={returnTo} /> : null}
      <label>
        Identifiant (5 chiffres)
        <input
          name="username"
          value={username}
          inputmode="numeric"
          pattern="\d{5}"
          maxlength={5}
          autocomplete="username"
          required
          autofocus={username === ''}
        />
      </label>
      <label>
        Mot de passe
        <input
          name="password"
          type="password"
          autocomplete="current-password"
          required
          autofocus={username !== ''}
        />
      </label>
      <button type="submit">Se connecter</button>
    </form>
    <p class="muted">
      Pas de compte, ou mot de passe oublié ? Demandez à l'admin des outils
      Dreadcast.
    </p>
  </Layout>
);
