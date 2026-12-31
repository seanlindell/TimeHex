# Build stage: install every dependency and produce the Nitro output.
FROM node:22-alpine AS build

# Enable corepack; pnpm version comes from package.json's `packageManager` field
RUN corepack enable

WORKDIR /app

# .npmrc sets node-linker=hoisted, which the install has to see.
COPY package.json pnpm-lock.yaml .npmrc ./

# Install dependencies with build scripts enabled
RUN pnpm config set ignore-scripts false && \
    pnpm install --frozen-lockfile

# Copy the rest of the app (see .dockerignore for what stays out)
COPY . .

# Build the Nuxt app (raise Node heap; default ~1.9GB OOMs on Nuxt+Vite+Tailwind v4)
RUN NODE_OPTIONS=--max-old-space-size=4096 pnpm run build

# Runtime stage: only what the built server needs, run as the unprivileged
# `node` user the base image ships.
FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production \
    NITRO_HOST=0.0.0.0 \
    NITRO_PORT=3000

# .output is self-contained (Nitro bundles its dependencies). drizzle/ holds
# the SQL migrations and their journal, which server/plugins/00.migrate.ts
# applies on boot from ./drizzle relative to the working directory.
COPY --from=build --chown=node:node /app/.output ./.output
COPY --from=build --chown=node:node /app/drizzle ./drizzle
# The license and the notices of the bundled icons and font travel with the image.
COPY --from=build --chown=node:node /app/LICENSE /app/NOTICE /app/THIRD_PARTY_NOTICES.md ./

USER node

EXPOSE 3000

# /api/health answers 200 only once the boot-time migrations have finished and
# the database answers `SELECT 1`, so a container that has lost PostgreSQL
# shows as unhealthy rather than as one that "started fine". The image has no
# curl; Node makes the request. The start period covers the migrations, which
# replay the whole chain on a fresh database; failures inside it don't count.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.NITRO_PORT||process.env.PORT||3000)+'/api/health',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", ".output/server/index.mjs"]
