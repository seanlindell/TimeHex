FROM node:22-alpine

# Enable corepack; pnpm version comes from package.json's `packageManager` field
RUN corepack enable

WORKDIR /app

# Copy package files (patches/ is referenced by patchedDependencies, needed at install time)
COPY package.json pnpm-lock.yaml ./
COPY patches ./patches

# Install dependencies with build scripts enabled
RUN pnpm config set ignore-scripts false && \
    pnpm install --frozen-lockfile

# Copy the rest of the app
COPY . .

# Build the Nuxt app (raise Node heap; default ~1.9GB OOMs on Nuxt+Vite+Tailwind v4)
RUN NODE_OPTIONS=--max-old-space-size=4096 pnpm run build

# Expose port
EXPOSE 3000

# Start the app
CMD ["node", ".output/server/index.mjs"]