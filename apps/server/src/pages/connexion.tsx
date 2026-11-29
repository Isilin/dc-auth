import { Layout, Notice } from './layout.js';

/**
 * Sign-in form. `oauthQuery` is the signed query an app's authorization
 * request brought here: posted back, it resumes that request once signed in.
 */
export const ConnexionPage = ({
  oauthQuery,
  returnTo,
  username = '',
  error,
}: {
  oauthQuery?: string;
  returnTo?: string;
  username?: string;
  error?: string;
}) => (
  <Layout title="Connexion" narrow>
    <h1>Connexion</h1>
    <p class="lead">Avec l'identifiant de ton personnage Dreadcast.</p>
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
      Pas de compte, ou mot de passe oublié ? Demande à l'admin des outils
      Dreadcast.
    </p>
  </Layout>
);
