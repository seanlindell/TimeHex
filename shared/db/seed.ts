import "dotenv/config";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { JS_TRIM_CHARS, normalizeEmail } from "../utils/email";

/**
 * Populates a scratch database with sample data for the one account it holds.
 * See CLAUDE.md, "Testing and local environments".
 *
 * This is a development convenience, not a migration: nothing runs it
 * automatically and it is never applied to a real deployment.
 *
 *   pnpm db:seed                       three days of history
 *   pnpm db:seed --full                ninety days
 *   pnpm db:seed --days 14             an explicit span
 *   pnpm db:seed --email a@b.test      pick the account when more than one exists
 *
 * The SQL lives next to this file in `seed.sql`, which does the actual work;
 * this wrapper exists to resolve the target account, refuse the ambiguous
 * cases, and run the whole thing in one transaction so a failure leaves nothing
 * behind. Running it through node also means no `psql` on PATH is required.
 */

const MINIMAL_DAYS = 3;
const FULL_DAYS = 90;

interface SeedOptions {
	days: number;
	email: string | null;
}

function parseArguments(argv: string[]): SeedOptions {
	let days = MINIMAL_DAYS;
	let email: string | null = null;

	for (let index = 0; index < argv.length; index++) {
		const argument = argv[index];

		if (argument === "--full") {
			days = FULL_DAYS;
		} else if (argument === "--days") {
			const value = Number(argv[++index]);
			if (!Number.isInteger(value) || value < 1) {
				throw new Error("--days needs a positive whole number of days.");
			}
			days = value;
		} else if (argument === "--email") {
			email = argv[++index] ?? null;
			if (email == null) {
				throw new Error("--email needs an address.");
			}
		} else {
			throw new Error(`Unrecognized argument "${argument}".`);
		}
	}

	return { days, email };
}

/**
 * Finds the account to seed. Guessing would be the one failure mode that
 * actually costs something — writing a hundred entries onto the wrong account —
 * so anything ambiguous stops here with an instruction instead.
 */
async function resolveUser(
	client: pg.Client,
	email: string | null,
): Promise<{ id: number; email: string }> {
	if (email != null) {
		const normalized = normalizeEmail(email);
		const { rows } = await client.query<{ id: number; email: string }>(
			"SELECT id, email FROM users WHERE lower(btrim(email, $2) COLLATE \"C\") = $1 ORDER BY email_verified DESC, id ASC",
			[normalized, JS_TRIM_CHARS],
		);

		if (rows.length === 0) {
			throw new Error(
				`No account with the email "${email}" exists in this database.`,
			);
		}

		if (rows.length > 1) {
			const addresses = rows.map((row) => row.email).join(", ");
			throw new Error(
				`More than one account matches "${email}" (${addresses}). Resolve the duplicate addresses before seeding.`,
			);
		}

		return rows[0]!;
	}

	const { rows } = await client.query<{ id: number; email: string }>(
		"SELECT id, email FROM users ORDER BY id",
	);

	if (rows.length === 0) {
		throw new Error(
			"This database has no accounts yet. Sign up through the app first, then run this again.",
		);
	}

	if (rows.length > 1) {
		const addresses = rows.map((row) => row.email).join(", ");
		throw new Error(
			`This database holds ${rows.length} accounts (${addresses}). Re-run with --email to say which one to seed.`,
		);
	}

	return rows[0]!;
}

async function main(): Promise<void> {
	const options = parseArguments(process.argv.slice(2));

	if (!process.env.DATABASE_URL) {
		throw new Error("DATABASE_URL is not set.");
	}

	const seedSql = readFileSync(
		join(dirname(fileURLToPath(import.meta.url)), "seed.sql"),
		"utf8",
	);
	const client = new pg.Client(process.env.DATABASE_URL);
	await client.connect();

	try {
		const user = await resolveUser(client, options.email);

		await client.query("BEGIN");

		try {
			// `seed.sql` reads both of these through `current_setting`. They are set
			// as parameterized queries on this connection because the seed file
			// itself is executed as one multi-statement string, which cannot carry
			// bind parameters.
			await client.query(
				"SELECT set_config('timehex.seed_user_id', $1, true)",
				[String(user.id)],
			);
			await client.query("SELECT set_config('timehex.seed_days', $1, true)", [
				String(options.days),
			]);
			await client.query(seedSql);
			await client.query("COMMIT");
		} catch (error) {
			await client.query("ROLLBACK");
			throw error;
		}

		const { rows } = await client.query<{
			database: string;
			entries: string;
			buckets: string;
			goals: string;
			tags: string;
		}>(
			`SELECT
				current_database() AS database,
				(SELECT count(*) FROM time_entries WHERE user_id = $1) AS entries,
				(SELECT count(*) FROM time_buckets WHERE user_id = $1) AS buckets,
				(SELECT count(*) FROM time_goals WHERE user_id = $1) AS goals,
				(SELECT count(*) FROM tags WHERE user_id = $1) AS tags`,
			[user.id],
		);

		// Naming the database is the cheapest protection against the one mistake
		// that matters: a missing DATABASE_URL silently falls back to `.env`, and
		// the reader should be able to see which database this actually hit.
		const counts = rows[0]!;
		console.log(
			`Seeded ${user.email} in "${counts.database}" with ${counts.buckets} buckets, ${counts.tags} tags, ${counts.goals} goals and ${counts.entries} entries across ${options.days} days.`,
		);
	} finally {
		await client.end();
	}
}

main().catch((error: unknown) => {
	console.error(
		`[seed] ${error instanceof Error ? error.message : String(error)}`,
	);
	process.exit(1);
});
