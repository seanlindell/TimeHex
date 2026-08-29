import { readFile } from "node:fs/promises";
import type pg from "pg";
import { afterAll, afterEach, inject } from "vitest";

/**
 * Runs in each test worker, before the test file it belongs to is imported.
 *
 * The assignment below has to happen at module scope: `shared/db` builds its
 * connection pool from `DATABASE_URL` the moment it is first imported, and the
 * test file's own imports run after this file has finished.
 */

const databaseUrl = inject("databaseUrl");
const serverLogFile = inject("serverLogFile");

process.env.DATABASE_URL = databaseUrl;

/** How many lines of the server's log a failure is worth. */
const LOG_TAIL_LINES = 40;

let diagnosticsPrinted = false;

/**
 * The first failure in a file explains where its data is and how to keep it.
 * Later failures in the same file would repeat the same paragraph, so they
 * don't.
 */
afterEach(async (context) => {
	if (diagnosticsPrinted || context.task.result?.state !== "fail") return;
	diagnosticsPrinted = true;

	const lines = [
		"",
		`[integration] "${context.task.name}" failed against a real database.`,
		`  database:   ${databaseUrl}`,
		"  keep it:    re-run with TIMEHEX_KEEP_TEST_DB=1 to inspect the rows this test left behind",
	];

	if (serverLogFile != null) {
		const log = await readFile(serverLogFile, "utf8").catch(() => null);

		if (log != null) {
			const tail = log.trimEnd().split("\n").slice(-LOG_TAIL_LINES);
			lines.push(`  server log: ${serverLogFile}`, ...tail.map((line) => `    | ${line}`));
		}
	}

	console.error(lines.join("\n"));
});

// Every worker opens its own pool. Vitest would eventually tear the worker down
// regardless, but an unclosed pool holds backends open on a server the global
// teardown is about to try to drop a database on.
afterAll(async () => {
	const { db } = await import("~~/shared/db");
	await (db.$client as pg.Pool).end();
});
