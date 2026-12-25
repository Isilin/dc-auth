# dc-auth — identité des outils Dreadcast

Un compte par joueur, valable pour tous les outils Dreadcast (knx, Dreadcast Simulator, et les
suivants). L'identifiant est l'id du personnage Dreadcast (5 chiffres), avec un mot de passe.
Il n'y a pas d'e-mail ni d'inscription libre : l'admin crée les comptes et réinitialise les mots de
passe, et le joueur change le sien quand il veut.

Production : `https://dc-auth.isilinbn.fr` (forge, Coolify). Les apps délèguent la connexion en
**OpenID Connect** : code d'autorisation + PKCE, client confidentiel, sans écran de consentement.

```
navigateur ──► app (Hono)                      ──► dc-auth (Hono + Better Auth)
                │ /api/auth/login   → 302 ───────►  /connexion (id perso + mot de passe)
                │ /api/auth/callback ◄── code ────  jeton d'identité : sub, preferred_username, name
                │ session de l'app (cookie dc_session, table private.session)
                │ /api/auth/backchannel-logout ◄── réinitialisation, désactivation, déconnexion
```

- **dc-auth** porte les comptes, les mots de passe (bcrypt), ses propres sessions, les clients OIDC
  et trois pages : `/connexion`, `/compte` (changer son mot de passe) et `/admin` (comptes).
- **Chaque app** garde sa session locale et relie le `sub` OIDC à son propre utilisateur. Une
  réinitialisation ou une désactivation dans `/admin` envoie un _back-channel logout_ : les sessions
  du joueur dans les apps tombent aussitôt.
- Si dc-auth est indisponible, plus personne ne peut se connecter, mais les sessions déjà ouvertes
  dans les apps continuent.

## Dépôt

| Dossier                  | Contenu                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| `apps/server`            | le service : Better Auth (plugins username, admin, jwt, OAuth provider), pages Hono JSX, CLI |
| `apps/server/migrations` | SQL du schéma, appliqué au démarrage (`DB_MIGRATE=1`)                                        |
| `packages/client`        | `@isilin/dc-auth-client`, publié sur npm : ce que les apps installent                        |
| `tests`                  | intégration : dc-auth sur PGlite, une app cliente, un navigateur simulé                      |

Chaîne d'outils : pnpm + Vite+ (`vp`), comme knx et Dreadcast Simulator.

| Commande                                | Rôle                                                                                   |
| --------------------------------------- | -------------------------------------------------------------------------------------- |
| `vp check`                              | format, lint, types                                                                    |
| `vp test run`                           | tests (unitaires et intégration, sans base à installer)                                |
| `pnpm build`                            | paquet client (`packages/client/dist`) et serveur groupé (`apps/server/dist`)          |
| `pnpm --filter ./apps/server dev:local` | dc-auth sur PGlite en mémoire, `http://localhost:3100`, admin `00001`                  |
| `pnpm db:generate [nom]`                | écrit la migration suivante après un changement de plugin ou de version de Better Auth |

Better Auth est figé (`1.7.28`) : le plugin OAuth provider est récent, une montée de version passe par
les tests d'intégration et `pnpm db:generate`. Il est aussi patché
(`patches/@better-auth__oauth-provider@1.7.28.patch`) : l'option `validateRedirectUri` du plugin,
qui accepte les `*`, ne valait que pour la connexion ; le patch l'applique aussi aux URI de
déconnexion. À chaque montée de version, refaire le patch (`pnpm patch`) ou le retirer si le plugin
le fait lui-même.

## Exploitation (CLI dans le conteneur)

```sh
node dist/cli.js admin:create <id> <nom>      # premier compte admin, mot de passe affiché une fois
node dist/cli.js user:create <id> <nom>       # compte joueur (même chose que /admin)
node dist/cli.js user:password <id>           # nouveau mot de passe, toutes les sessions coupées
node dist/cli.js user:import <fichier.json>   # [{ "username", "name", "passwordHash" }] (bcrypt)
node dist/cli.js client:create <nom> --redirect <uri> [--redirect <uri>…] \
  [--post-logout <uri>…] [--backchannel <uri>]
node dist/cli.js client:list
```

Sur forge : `docker exec <conteneur> node dist/cli.js …`. La création d'un client exige qu'un compte
admin existe : la CLI ouvre une session admin éphémère, puis la supprime.

### Brancher une app

Une app = deux clients : la prod, et un client « dev » pour ses previews Vercel et `localhost`.

```sh
node dist/cli.js client:create knx \
  --redirect https://knx.isilinbn.fr/api/auth/callback \
  --post-logout https://knx.isilinbn.fr/ \
  --backchannel https://knx.isilinbn.fr/api/auth/backchannel-logout

node dist/cli.js client:create knx-dev \
  --redirect 'https://knx-*-isilin-team.vercel.app/api/auth/callback' \
  --redirect http://localhost:5173/api/auth/callback \
  --post-logout 'https://knx-*-isilin-team.vercel.app/' \
  --post-logout http://localhost:5173/
```

Dans une URI de retour (`--redirect`) comme de déconnexion (`--post-logout`), `*` remplace **un
seul libellé** du nom d'hôte (`[a-z0-9-]+`) : chemin, port et schéma restent exacts. C'est réservé
aux previews.

Côté app (Hono) :

```ts
import { createDcAuth } from '@isilin/dc-auth-client';
import { pgSessionStore } from '@isilin/dc-auth-client/pg';

const dcAuth = createDcAuth({
  issuer: 'https://dc-auth.isilinbn.fr/api/auth',
  clientId: process.env.DC_AUTH_CLIENT_ID!,
  clientSecret: process.env.DC_AUTH_CLIENT_SECRET!,
  secret: process.env.DC_AUTH_COOKIE_SECRET!, // 32 caractères au moins
  sessions: pgSessionStore(pool, { table: 'private.session' }),
  onLogin: async ({ subject, dreadcastId, name }) =>
    findOrCreateUser(subject, dreadcastId, name),
  loadUser: (userId) => loadUser(userId),
  origin: 'https://knx.isilinbn.fr', // sans : l'origine de la requête (previews)
});

app.route('/', dcAuth.routes); // /api/auth/login, callback, logout, backchannel-logout
app.get('/api/me', dcAuth.requireUser, (c) => c.json(c.var.user)); // 401 sans session
```

Côté navigateur : `signIn()` et `signOut()` de `@isilin/dc-auth-client/browser`. La déconnexion
ferme aussi la session dc-auth, donc les autres outils.

La page de connexion prend les couleurs de l'app qui y envoie et la nomme (« Pour continuer vers
Dreadcast Simulator »), d'après le nom du client OIDC : `dc-simulator`, `knx` et `deepdive`, ou ces
noms suivis d'un tiret (`dc-simulator-dev`). Les correspondances sont dans `apps/server/src/pages/themes.ts`,
les couleurs dans `pages/layout.tsx` ; une app absente de la liste garde le thème neutre.

## Déploiement

- **Image** : `ghcr.io/isilin/dc-auth`, construite par GitHub Actions (`deploy-prod.yml`), jamais sur
  forge. Coolify tire `:latest` à chaque déploiement.
- **Branches** : gitflow. Les PR visent `develop` et y sont fusionnées en squash ; `main` ne
  reçoit que les versions publiées, et seul le workflow de release y écrit. Aucune PR ne ramène
  `main` dans `develop`. Correctif urgent : une PR `fix:` vers `develop`, puis la PR de release.
- **Titres de PR** : le titre devient le message du commit et la ligne du CHANGELOG. C'est un
  commit conventionnel en anglais (`feat: …`, `fix: …`, `perf: …`, `feat!: …` pour un changement
  cassant), vérifié par `pr-title.yml`. `chore:`, `ci:`, `docs:`, `test:`, `refactor:` et `build:`
  n'apparaissent pas dans le CHANGELOG.
- **Versions** : release-please, un composant pour le serveur (déploiement) et un pour le paquet
  client (publication npm par _trusted publishing_, avec provenance). Une seule PR de release reste
  ouverte sur `develop` ; la fusionner pose les tags, avance `main` sur ce commit, déploie le
  serveur et publie le client (`release-please.yml`). Release-please ne tourne que si la variable
  de dépôt `RELEASES_ENABLED` vaut `true`. « Deploy prod » se lance aussi à la main avec un tag
  (retour arrière) ou une branche. Les migrations ne vont qu'en avant : elles doivent rester
  compatibles avec la version précédente.
- **Base** : `dc_auth` sur forge-pg, rôle propriétaire `dc_auth_app` non superuser, collation ICU
  `en-US`, CONNECT retiré à PUBLIC (même procédure que Dreadcast Simulator).

| Variable             | Valeur                                                                     |
| -------------------- | -------------------------------------------------------------------------- |
| `DATABASE_URL`       | `postgres://dc_auth_app:…@<forge-pg>:5432/dc_auth`                         |
| `BETTER_AUTH_URL`    | `https://dc-auth.isilinbn.fr`                                              |
| `BETTER_AUTH_SECRET` | 32 caractères au moins (`openssl rand -base64 48`), à garder hors du dépôt |
| `TRUSTED_PROXIES`    | facultatif : adresses ou plages de Traefik                                 |

Secrets du dépôt GitHub pour le déploiement : `COOLIFY_URL`, `COOLIFY_TOKEN`, `COOLIFY_APP_UUID`.

## Sécurité

- Les id de perso sont publics en jeu : le mot de passe est le seul secret. D'où 10 caractères
  minimum (72 au plus, limite de bcrypt), 5 essais par minute et par IP, et 10 échecs par compte en
  15 minutes, quelle que soit l'IP.
- Les mots de passe générés font 16 caractères aléatoires et ne s'affichent qu'une fois.
- Les formulaires refusent toute autre origine que dc-auth. Les cookies sont `Secure`, `HttpOnly` et
  `SameSite=Lax`.
- Better Auth exige un e-mail : chaque compte reçoit `<id>@joueurs.invalid` (domaine réservé), jamais
  affiché ni utilisé.
