# @isilin/dc-auth-client

Sign-in through [dc-auth](https://github.com/Isilin/dc-auth) (OpenID Connect) for Hono apps: login,
callback, local sessions, sign-out, and back-channel logout. Used by the Dreadcast tools.

```ts
import { createDcAuth } from '@isilin/dc-auth-client';
import { signIn, signOut } from '@isilin/dc-auth-client/browser';
import { pgSessionStore, sessionTableSql } from '@isilin/dc-auth-client/pg';
```

- `createDcAuth(options)` returns `routes` (mount at the root of the app), `requireUser` (401 without
  a live session), `optionalUser`, and `resolve`.
- Sessions belong to the app: `pgSessionStore` keeps them in Postgres (`sessionTableSql()` gives the
  table), `memorySessionStore` in memory. Only the sha256 of a session token is stored.
- `onLogin({ subject, dreadcastId, name })` maps dc-auth's account to the app's own user.

See the dc-auth README for registering an app.
