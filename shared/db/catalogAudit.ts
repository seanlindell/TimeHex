import type pg from "pg";
import {
	catalogCodeError,
	catalogColorError,
	catalogNameError,
	goalWeightError,
	GOAL_RANGE_MAX_SECONDS,
} from "../utils/catalogValidation";

/**
 * The checks behind `pnpm db:audit` (`audit-catalog.ts`): bucket, tag and
 * goal rows, goal ranges and goal overrides that the current validation rules
 * would refuse. Read-only. Kept apart from the script so a test can run it
 * against a real database.
 */

export interface Violation {
	table: string;
	id: number;
	userId: number | null;
	label: string;
	problem: string;
}

async function auditIdentityTable(
	client: pg.ClientBase,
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

async function auditGoalWeights(client: pg.ClientBase): Promise<Violation[]> {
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

async function auditGoalRanges(client: pg.ClientBase): Promise<Violation[]> {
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

async function auditGoalOverrides(client: pg.ClientBase): Promise<Violation[]> {
	// The rules `GoalOverrideService` applies to a new or edited override. The
	// table has no check constraints for them, so a row written another way
	// (or before the rules) can break them (#289).
	const { rows } = await client.query<{
		id: number;
		user_id: number;
		time_goal_id: number;
		date: string;
		minimum: string | null;
		maximum: string | null;
		reason: string;
	}>(
		`SELECT o.id, g.user_id, o.time_goal_id, o.date::text AS date, o.minimum, o.maximum, o.reason
		 FROM time_goal_overrides o
		 JOIN time_goals g ON g.id = o.time_goal_id
		 ORDER BY o.id`,
	);

	const violations: Violation[] = [];

	for (const row of rows) {
		const minimum = row.minimum == null ? null : Number(row.minimum);
		const maximum = row.maximum == null ? null : Number(row.maximum);
		const label = `goal ${row.time_goal_id} on ${row.date} [${row.minimum ?? "-"}, ${row.maximum ?? "-"}]`;
		const problems: string[] = [];

		if (minimum != null && minimum < 0) problems.push("Minimum is negative.");
		if (maximum != null && maximum < 0) problems.push("Maximum is negative.");
		if (minimum != null && maximum != null && minimum > maximum) problems.push("Minimum exceeds maximum.");
		if (row.reason.trim().length === 0) problems.push("Reason is blank.");

		for (const problem of problems)
			violations.push({ table: "time_goal_overrides", id: row.id, userId: row.user_id, label, problem });
	}

	return violations;
}

/** Every violation in the database, table by table. Reads only. */
export async function auditCatalog(client: pg.ClientBase): Promise<Violation[]> {
	return [
		...(await auditIdentityTable(client, "time_buckets")),
		...(await auditIdentityTable(client, "tags")),
		...(await auditIdentityTable(client, "time_goals")),
		...(await auditGoalWeights(client)),
		...(await auditGoalRanges(client)),
		...(await auditGoalOverrides(client)),
	];
}

/**
 * The report's headline. One row can break several rules, so it counts both
 * (it used to call the number of violations a number of rows).
 */
export function describeViolationCount(violations: Violation[]): string {
	const rows = new Set(violations.map((violation) => `${violation.table}#${violation.id}`)).size;
	return `${violations.length} violation(s) in ${rows} row(s)`;
}
