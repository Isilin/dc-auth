# syntax=docker/dockerfile:1

# Production image (forge, via Coolify): built by GitHub Actions, never on the
# server. The final stage holds only the bundled server (dist/) and the SQL
# migrations: no node_modules, no sources.

# --- Build ---------------------------------------------------------------------
# glibc (Debian): the Vite+ binaries are only experimental on musl (Alpine).
FROM node:26-slim AS build
WORKDIR /app

# Node 25+ no longer ships Corepack: install it to get the pnpm version of
# package.json (packageManager). No git here: no pre-commit hook either.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    VP_GIT_HOOKS=0
RUN npm install --global corepack@0.36.0 && corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY packages/client/package.json packages/client/
COPY patches/ patches/
RUN --mount=type=cache,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store

COPY . .
RUN pnpm --filter ./apps/server build

# --- Runtime -------------------------------------------------------------------
FROM node:26-alpine
WORKDIR /app

# The image only runs on forge, against its own database: it applies the
# pending migrations at startup (src/node.ts), DB_MIGRATE=0 to skip.
ENV NODE_ENV=production \
    PORT=3000 \
    MIGRATIONS_DIR=/app/migrations \
    DB_MIGRATE=1

COPY --from=build --chown=node:node /app/apps/server/dist ./dist
COPY --from=build --chown=node:node /app/apps/server/migrations ./migrations

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/health || exit 1

CMD ["node", "--enable-source-maps", "dist/index.js"]
