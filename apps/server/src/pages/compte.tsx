import { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } from '../passwords.js';
import { Layout, Notice, type SignedInUser } from './layout.js';

export const ComptePage = ({
  user,
  error,
  changed = false,
}: {
  user: SignedInUser;
  error?: string;
  changed?: boolean;
}) => (
  <Layout title="Mon compte" user={user} narrow>
    <h1>Mon compte</h1>
    <p class="lead">
      {user.name} · identifiant {user.username}
    </p>
    {changed ? (
      <Notice kind="ok">
        Mot de passe changé. Tes autres sessions ont été fermées.
      </Notice>
    ) : null}
    {error ? <Notice kind="error">{error}</Notice> : null}
    <h2>Changer de mot de passe</h2>
    <form method="post" action="/compte" class="stack">
      <input
        type="text"
        name="username"
        value={user.username}
        autocomplete="username"
        hidden
      />
      <label>
        Mot de passe actuel
        <input
          name="current"
          type="password"
          autocomplete="current-password"
          required
        />
      </label>
      <label>
        Nouveau mot de passe ({MIN_PASSWORD_LENGTH} caractères minimum)
        <input
          name="next"
          type="password"
          autocomplete="new-password"
          minlength={MIN_PASSWORD_LENGTH}
          maxlength={MAX_PASSWORD_LENGTH}
          required
        />
      </label>
      <label>
        Nouveau mot de passe, encore
        <input
          name="confirm"
          type="password"
          autocomplete="new-password"
          minlength={MIN_PASSWORD_LENGTH}
          maxlength={MAX_PASSWORD_LENGTH}
          required
        />
      </label>
      <button type="submit">Changer le mot de passe</button>
    </form>
  </Layout>
);
