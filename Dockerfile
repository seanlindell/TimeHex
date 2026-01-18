FROM node:20-alpine

# Install pnpm
RUN corepack enable && corepack prepare pnpm@latest --activate

WORKDIR /app

# Copy package files
COPY package.json pnpm-lock.yaml ./

# Install dependencies with build scripts enabled
RUN pnpm config set ignore-scripts false && \
    pnpm install --frozen-lockfile

# Copy the rest of the app
COPY . .

# Build the Nuxt app
RUN pnpm run build

# Expose port
EXPOSE 3000

# Start the app
CMD ["node", ".output/server/index.mjs"]