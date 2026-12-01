import { migrateDatabase } from "#shared/db/migrator";
import { runBootMigrations } from "ls-layerbase/server/utils/bootMigrations";
import { logServerError } from "~~/shared/server/errorLog";

// The layer still owns readiness and exits on failure. Give it a logger that
// cannot print raw database errors while starting the production server.
export default defineNitroPlugin(() => {
	const config = useRuntimeConfig().layerbase;

	void runBootMigrations({
		migrate: migrateDatabase,
		enabled: config.migrateOnBoot !== false,
		folder: config.migrationsFolder,
		log: {
			info: console.info,
			error: (_message: string, error: unknown) => logServerError("Database migrations failed", error),
		},
	});
});
