import { Layout, Notice, type SignedInUser } from './layout.js';

export interface AccountRow {
  readonly id: string;
  readonly username: string;
  readonly name: string;
  readonly isAdmin: boolean;
  readonly banned: boolean;
  readonly createdAt: Date;
}

/** Outcome shown above the list after an action. */
export type AdminNotice =
  | {
      readonly kind: 'password';
      readonly username: string;
      readonly password: string;
      readonly created: boolean;
    }
  | { readonly kind: 'ok'; readonly message: string }
  | { readonly kind: 'error'; readonly message: string };

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });

const Action = ({
  action,
  userId,
  label,
  quiet = true,
  confirm,
}: {
  action: string;
  userId: string;
  label: string;
  quiet?: boolean;
  confirm?: string;
}) => (
  <form method="post" action={`/admin/${action}`}>
    <input type="hidden" name="userId" value={userId} />
    {confirm ? (
      <label
        class="muted"
        style="display:inline-flex;gap:.3rem;font-weight:400"
      >
        <input type="checkbox" name="confirm" value="yes" required />
        {confirm}
      </label>
    ) : null}
    <button type="submit" class={quiet ? 'quiet' : undefined}>
      {label}
    </button>
  </form>
);

export const AdminPage = ({
  user,
  accounts,
  query,
  notice,
}: {
  user: SignedInUser;
  accounts: ReadonlyArray<AccountRow>;
  query: string;
  notice?: AdminNotice;
}) => (
  <Layout title="Comptes" user={user}>
    <h1>Comptes</h1>
    {notice?.kind === 'password' ? (
      <Notice kind="ok">
        {notice.created ? 'Compte créé' : 'Mot de passe réinitialisé'} pour{' '}
        {notice.username}. Mot de passe à transmettre au joueur, affiché une
        seule fois : <span class="secret">{notice.password}</span>
      </Notice>
    ) : null}
    {notice?.kind === 'ok' ? <Notice kind="ok">{notice.message}</Notice> : null}
    {notice?.kind === 'error' ? (
      <Notice kind="error">{notice.message}</Notice>
    ) : null}

    <h2>Créer un compte</h2>
    <form method="post" action="/admin/creer" class="row">
      <label>
        Identifiant du perso (5 chiffres)
        <input
          name="username"
          inputmode="numeric"
          pattern="\d{5}"
          maxlength={5}
          required
        />
      </label>
      <label>
        Nom du perso
        <input name="name" maxlength={80} required />
      </label>
      <button type="submit">Créer</button>
    </form>

    <h2>Comptes existants ({accounts.length})</h2>
    <form method="get" action="/admin" class="row" role="search">
      <label>
        Chercher (identifiant ou nom)
        <input name="q" value={query} />
      </label>
      <button type="submit" class="quiet">
        Chercher
      </button>
    </form>
    <table>
      <thead>
        <tr>
          <th scope="col">Identifiant</th>
          <th scope="col">Nom</th>
          <th scope="col">Créé le</th>
          <th scope="col">
            <span class="muted">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {accounts.map((account) => (
          <tr>
            <td>{account.username}</td>
            <td>
              {account.name}
              {account.isAdmin ? <span class="muted"> · admin</span> : null}
              {account.banned ? <span class="muted"> · désactivé</span> : null}
            </td>
            <td>{dateFormat.format(account.createdAt)}</td>
            <td class="actions">
              <Action
                action="reinitialiser"
                userId={account.id}
                label="Réinitialiser"
              />
              {account.id === user.id ? null : account.banned ? (
                <Action
                  action="reactiver"
                  userId={account.id}
                  label="Réactiver"
                />
              ) : (
                <Action
                  action="desactiver"
                  userId={account.id}
                  label="Désactiver"
                />
              )}
              {account.id === user.id ? null : (
                <Action
                  action="supprimer"
                  userId={account.id}
                  label="Supprimer"
                  confirm="sûr"
                />
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </Layout>
);
