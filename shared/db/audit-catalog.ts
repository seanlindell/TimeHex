import "dotenv/config";
import pg from "pg";
import {
	catalogCodeError,
	catalogColorError,
	catalogNameError,
	goalWeightError,
	GOAL_RANGE_MAX_SECONDS,
} from "../utils/catalogValidation";

/**
 * Reports bucket, tag and goal rows that the current validation rules would
 * refuse, without touching any of them.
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

interface Violation {
	table: string;
	id: number;
	userId: number | null;
	label: string;
	problem: string;
}

async function auditIdentityTable(
	client: pg.Client,
	table: "time_buckets" | "tags" | "time_goals",
): Promise<Violation[]> {
	const { rows } = await client.query<{
		id: number;
		user_id: number;
		name: string;
		code: string;
		color: string;
	}>(`SELECT id, user_id, name, code, color FROM ${table} ORDER BY id`);

	const violations: Violation[] = [];

	for (const row of rows) {
		for (const problem of [catalogNameError(row.name), catalogCodeError(row.code), catalogColorError(row.color)]) {
			if (problem != null)
				violations.push({ table, id: row.id, userId: row.user_id, label: `${row.code} ${row.name}`, problem });
		}
	}

	return violations;
}

async function auditGoalWeights(client: pg.Client): Promise<Violation[]> {
	const { rows } = await client.query<{ id: number; user_id: number; name: string; weight: string }>(
		"SELECT id, user_id, name, weight FROM time_goals ORDER BY id",
	);

	return rows
		.map((row) => ({ row, problem: goalWeightError(row.weight) }))
		.filter((candidate) => candidate.problem != null)
		.map(({ row, problem }) => ({
			table: "time_goals",
			id: row.id,
			userId: row.user_id,
			label: `${row.name} (weight ${row.weight})`,
			problem: problem!,
		}));
}

async function auditGoalRanges(client: pg.Client): Promise<Violation[]> {
	// The user id lives on the goal, not the range, so the report can name an
	// account for every row it prints.
	const { rows } = await client.query<{
		id: number;
		user_id: number;
		time_goal_id: number;
		minimum: string | null;
		maximum: string | null;
		time_type: string;
	}>(
		`SELECT r.id, g.user_id, r.time_goal_id, r.minimum, r.maximum, r.time_type
		 FROM time_goal_ranges r
		 JOIN time_goals g ON g.id = r.time_goal_id
		 ORDER BY r.id`,
	);

	const violations: Violation[] = [];

	for (const row of rows) {
		// bigint columns come back as strings from pg; the rules are about the
		// numbers they hold.
		const minimum = row.minimum == null ? null : Number(row.minimum);
		const maximum = row.maximum == null ? null : Number(row.maximum);
		const label = `goal ${row.time_goal_id} ${row.time_type} [${row.minimum ?? "-"}, ${row.maximum ?? "-"}]`;

		for (const [bound, name] of [
			[minimum, "Minimum"],
			[maximum, "Maximum"],
		] as const) {
			if (bound != null && (!Number.isInteger(bound) || bound < 0 || bound > GOAL_RANGE_MAX_SECONDS))
				violations.push({
					table: "time_goal_ranges",
					id: row.id,
					userId: row.user_id,
					label,
					problem: `${name} is outside 0–${GOAL_RANGE_MAX_SECONDS} seconds.`,
				});
		}

		if (minimum != null && maximum != null && minimum > maximum)
			violations.push({
				table: "time_goal_ranges",
				id: row.id,
				userId: row.user_id,
				label,
				problem: "Minimum exceeds maximum.",
			});
	}

	return violations;
}

async function main(): Promise<void> {
	if (!process.env.DATABASE_URL) {
		throw new Error("DATABASE_URL is not set.");
	}

	const client = new pg.Client(process.env.DATABASE_URL);
	await client.connect();

	try {
		const violations = [
			...(await auditIdentityTable(client, "time_buckets")),
			...(await auditIdentityTable(client, "tags")),
			...(await auditIdentityTable(client, "time_goals")),
			...(await auditGoalWeights(client)),
			...(await auditGoalRanges(client)),
		];

		const { rows } = await client.query<{ database: string }>("SELECT current_database() AS database");
		const database = rows[0]!.database;

		if (violations.length === 0) {
			console.log(`No bucket, tag or goal rows in "${database}" break the current validation rules.`);
			return;
		}

		console.log(`${violations.length} row(s) in "${database}" break the current validation rules:\n`);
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
