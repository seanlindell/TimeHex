import { runMigrations } from "#shared/db/migrate";

export default defineNitroPlugin(async () => {
	try {
		await runMigrations();
	} catch (error) {
		// Without the schema every request fails at its first query, and the
		// original unhandled rejection was easy to miss because the server kept
		// listening. Say what happened and stop instead.
		console.error(
			"[migrate] Database migrations failed. The app cannot serve requests against this database — check DATABASE_URL and that the database is reachable.",
			error,
		);
		process.exit(1);
	}
});
