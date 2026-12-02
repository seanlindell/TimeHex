import { resolve } from "node:path";
import pg from "pg";
// Imported by path, not auto-imported: `pnpm db:migrate` and the integration
// suite run this file outside Nitro.
import { postgresMigrator } from "ls-layerbase/server/utils/postgresMigrator";
import { connectionTimeoutMillis } from "./timeouts";

/**
 * Advisory lock id for the migration run. The layer has its own default; this
 * keeps the id the app has always used, so an instance still on the previous
 * release and one on this release take the same lock when they start together.
 */
export const MIGRATION_LOCK_ID = 827364501;

/** Relative to the server's working directory, as it always was. */
export const MIGRATIONS_FOLDER = "./drizzle";

/**
 * Applies pending migrations through LS Layerbase's PostgreSQL migrator, which
 * holds a session-level advisory lock on one connection across the whole run
 * (so two instances that boot together cannot replay the same DDL) and runs
 * the migrations on a second connection that sends their notices to the log.
 * The `RAISE WARNING`s matter: migration 0014 names every duplicate flow it
 * drops, so a timer lost to the old race can be reconstructed by hand.
 *
 * `server/plugins/00.migrate.ts` hands this to the layer's boot plugin, which
 * gives it the configured folder.
 */
export const migrateDatabase = postgresMigrator({
	createClient: () => new pg.Client({
		connectionString: process.env.DATABASE_URL!,
		connectionTimeoutMillis: connectionTimeoutMillis(),
	}),
	lockId: MIGRATION_LOCK_ID,
});

/** The same run outside Nitro: `pnpm db:migrate` and the integration suite. */
export async function runMigrations(folder: string = MIGRATIONS_FOLDER): Promise<void> {
	await migrateDatabase({ folder: resolve(folder) });
}
