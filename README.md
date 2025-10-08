# Nuxt Minimal Starter

Look at the [Nuxt documentation](https://nuxt.com/docs/getting-started/introduction) to learn more.

## Setup

Make sure to install dependencies:

```bash

# pnpm
pnpm install


```

## Development Server

Start the development server on `http://localhost:3000`:

```bash

# pnpm
pnpm dev

```

Start the development server with ssl on `https://localhost:3000` (so cookies will work on Safari):

```bash

# pnpm
pnpm ssl-dev

```

## Production

Build the application for production:

```bash

# pnpm
pnpm build

```

Locally preview production build:

```bash

# pnpm
pnpm preview

```

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.

## Setting up local SSL

Follow the MKCert guide for localhost here:
https://www.storyblok.com/faq/setting-up-https-on-localhost-in-nuxt-3

## Update local DB

```bash

npx drizzle-kit push;

```

We will eventually use migrations, TODO: Update this documentation once we do.

## Run prettier on all files

```bash

pnpm prettier . --write

```
## How to access the remote database
ssh onto the server then:

- Add your ip to the ufw whitelist

```bash

sudo ufw allow from <your-local-ip> to any port 5432

```

- Add your ip to the pg_hba.conf file

```bash

sudo nano /etc/postgresql/16/main/pg_hba.conf

```

## Run a one-off database migration

```bash

npx tsx db/migrate.ts

```