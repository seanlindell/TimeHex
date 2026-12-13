import "dotenv/config";
import pg from "pg";
import { auditCatalog, describeViolationCount } from "./catalogAudit";

/**
 * Reports bucket, tag and goal rows (goal ranges and overrides included) that
 * the current validation rules would refuse, without touching any of them. The
 * checks themselves are in `catalogAudit.ts`.
 *
 *   DATABASE_URL=... pnpm db:audit
 *
 * Server-side validation (issue #162) arrived after these tables already held
 * data, and rows written before it are not rewritten: an edit may post a
 * stored code or color back unchanged, so a legacy row stays editable instead
 * of becoming unsaveable. That is deliberate, and it means bad values persist
 * until someone changes them — which is what this script is for. It says what
 * is there; fixing anything is a human decision, taken in the app, because a
 * name or a color the tool invented would be worse than the one it replaced.
 */

async function main(): Promise<void> {
	if (!process.env.DATABASE_URL) {
		throw new Error("DATABASE_URL is not set.");
	}

	const client = new pg.Client(process.env.DATABASE_URL);
	await client.connect();

	try {
		const violations = await auditCatalog(client);

		const { rows } = await client.query<{ database: string }>("SELECT current_database() AS database");
		const database = rows[0]!.database;

		if (violations.length === 0) {
			console.log(`No bucket, tag, goal, goal range or goal override rows in "${database}" break the current validation rules.`);
			return;
		}

		console.log(`${describeViolationCount(violations)} in "${database}" break the current validation rules:\n`);
		for (const violation of violations) {
			console.log(`  ${violation.table} #${violation.id} (user ${violation.userId}) ${violation.label}`);
			console.log(`    ${violation.problem}`);
		}
		console.log(
			"\nNothing was changed. These rows still open, render and save — an edit may post a stored value back unchanged — but any field a client actually changes has to satisfy the rule above.",
		);
	} finally {
		await client.end();
	}
}

/**
 * A connection failure arrives as an AggregateError whose own message is empty
 * — reporting that verbatim would print nothing at all — so the causes are
 * unwrapped.
 */
function describeError(error: unknown): string {
	if (error instanceof AggregateError && error.errors.length > 0)
		return error.errors.map(describeError).join("; ");
	if (error instanceof Error) return error.message || error.name;
	return String(error);
}

main().catch((error: unknown) => {
	console.error(`[audit-catalog] ${describeError(error)}`);
	process.exit(1);
});
