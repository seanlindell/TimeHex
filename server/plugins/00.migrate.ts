import { migrateDatabase } from "#shared/db/migrator";

/**
 * Applies pending migrations when the server starts, through LS Layerbase's
 * boot plugin. On success it marks the schema ready (`isMigrated()`, which the
 * health route reads); on failure it logs the error and stops the process with
 * exit code 1, because every request would fail at its first query against a
 * schema that is half applied. The folder is the layer's
 * `layerbase.migrationsFolder` runtime config, `./drizzle` by default.
 */
export default defineMigrationPlugin(() => ({ migrate: migrateDatabase }));
