import "dotenv/config";
import { buildContainer } from "ls-layerbase/server/utils/container";
import { db } from "~~/shared/db";
import { registerServices } from "~~/server/container";
import type { User } from "~~/shared/types/service/User";

/**
 * Complimentary plans (issue #135), from the command line.
 *
 *   pnpm billing:comp show --email a@b.test
 *   pnpm billing:comp grant --email a@b.test --reason "Support goodwill" [--until 2027-06-01]
 *   pnpm billing:comp revoke --email a@b.test
 *   pnpm billing:comp grandfather [--reason "Existing account at billing launch"]
 *
 * `grant` puts one account on a comp that never ends, or that ends at
 * `--until` (an ISO 8601 date or instant; a bare date is midnight UTC). It
 * replaces any comp the account already held. `grandfather` is the
 * billing-launch step: every account without an open-ended comp gets one —
 * migration 0022 did the same at deploy time, and this catches the accounts
 * created since. Neither touches the subscription state, and no webhook can
 * undo them.
 *
 * A comp does not cancel a subscription the account already pays for; `grant`
 * says when the stored provider state shows one, which then has to be
 * canceled with the provider.
 *
 * Everything goes through the billing service in the app's own container, so
 * the validation is the app's. There is no HTTP endpoint for this on purpose:
 * granting comps is an operator's action, not an account's. Like the other
 * scripts here it connects to whatever `DATABASE_URL` names (or `.env`, when it
 * is unset), and says which database it used.
 */

const DEFAULT_GRANDFATHER_REASON = "Existing account at billing launch";

type Command =
	| { kind: "show"; email: string }
	| { kind: "grant"; email: string; reason: string; until: number | null }
	| { kind: "revoke"; email: string }
	| { kind: "grandfather"; reason: string };

const USAGE = `Usage:
  pnpm billing:comp show --email <address>
  pnpm billing:comp grant --email <address> --reason <text> [--until <ISO date or instant>]
  pnpm billing:comp revoke --email <address>
  pnpm billing:comp grandfather [--reason <text>]`;

function parseArguments(argv: string[]): Command {
	const [kind, ...rest] = argv;
	const flags = new Map<string, string>();

	for (let index = 0; index < rest.length; index++) {
		const flag = rest[index]!;
		if (!["--email", "--reason", "--until"].includes(flag)) {
			throw new Error(`Unrecognized argument "${flag}".\n${USAGE}`);
		}
		const value = rest[++index];
		if (value === undefined || value.startsWith("--")) {
			throw new Error(`${flag} needs a value.\n${USAGE}`);
		}
		flags.set(flag, value);
	}

	const allow = (...allowed: string[]) => {
		for (const flag of flags.keys()) {
			if (!allowed.includes(flag)) throw new Error(`${kind} does not take ${flag}.\n${USAGE}`);
		}
	};
	const email = () => {
		const value = flags.get("--email");
		if (value === undefined) throw new Error(`${kind} needs --email.\n${USAGE}`);
		return value;
	};

	switch (kind) {
		case "show":
			allow("--email");
			return { kind, email: email() };
		case "revoke":
			allow("--email");
			return { kind, email: email() };
		case "grant": {
			allow("--email", "--reason", "--until");
			const reason = flags.get("--reason");
			if (reason === undefined) throw new Error(`grant needs --reason.\n${USAGE}`);
			const untilText = flags.get("--until");
			let until: number | null = null;
			if (untilText !== undefined) {
				until = Date.parse(untilText);
				if (Number.isNaN(until)) throw new Error(`--until "${untilText}" is not a date.`);
			}
			return { kind, email: email(), reason, until };
		}
		case "grandfather":
			allow("--reason");
			return { kind, reason: flags.get("--reason") ?? DEFAULT_GRANDFATHER_REASON };
		default:
			throw new Error(kind === undefined ? USAGE : `Unknown command "${kind}".\n${USAGE}`);
	}
}

/** The database the pool is pointed at, without the credentials. */
function databaseName(): string {
	const url = process.env.DATABASE_URL;
	if (!url) return "(no DATABASE_URL)";
	try {
		const parsed = new URL(url);
		return `${parsed.host}${parsed.pathname}`;
	} catch {
		return "(unparseable DATABASE_URL)";
	}
}

function instant(epochMs: number | null): string {
	return epochMs === null ? "—" : new Date(epochMs).toISOString();
}

function describe(user: User): string {
	const now = Date.now();
	const comp = user.ComplimentarySince === null
		? "none"
		: `since ${instant(user.ComplimentarySince)}, ${user.ComplimentaryUntil === null ? "never ends" : `ends ${instant(user.ComplimentaryUntil)}`}`
			+ `${user.ComplimentaryUntil !== null && user.ComplimentaryUntil <= now ? " (lapsed)" : ""}`
			+ ` — "${user.ComplimentaryReason ?? ""}"`;

	return [
		`Account ${user.Id} <${user.Email}>`,
		`  Complimentary: ${comp}`,
		`  Subscription:  ${user.SubscriptionStatus ?? "never subscribed"}`
			+ `, paid through ${instant(user.PaidThrough)}`
			+ (user.SubscriptionCancelsAt !== null ? `, cancels ${instant(user.SubscriptionCancelsAt)}` : "")
			+ (user.SubscriptionResumesAt !== null ? `, resumes ${instant(user.SubscriptionResumesAt)}` : ""),
	].join("\n");
}

async function main(): Promise<void> {
	const command = parseArguments(process.argv.slice(2));
	const container = buildContainer(registerServices);
	const userService = container.resolve("userService");
	const billingService = container.resolve("billingService");

	console.log(`[billing:comp] Database: ${databaseName()}`);

	if (command.kind === "grandfather") {
		const changed = await billingService.grandfatherAllAccounts(command.reason);
		console.log(`Grandfathered ${changed} account(s) onto an open-ended complimentary plan ("${command.reason.trim()}").`);
		return;
	}

	const matches = await userService.getUsersByEmail(command.email);
	if (matches.length === 0) throw new Error(`No account with the email "${command.email}" exists in this database.`);

	let found: User;
	if (matches.length === 1) {
		found = matches[0]!;
	} else {
		const exact = matches.find((user) => user.Email === command.email);
		if (exact === undefined) {
			const accounts = matches.map((user) => `#${user.Id} <${user.Email}>`).join(", ");
			throw new Error(
				`More than one account matches "${command.email}" (${accounts}). `
				+ "Re-run with the exact stored email address or resolve the duplicate accounts first.",
			);
		}
		found = exact;
	}

	if (command.kind === "grant") {
		const outcome = await billingService.grantComplimentary(found.Id, command.until, command.reason);
		if (outcome.Status === "invalid") throw new Error(outcome.Reason);
		if (outcome.Status === "not_found") throw new Error(`Account ${found.Id} disappeared before the grant.`);

		console.log(`Granted a complimentary plan to ${found.Email}${outcome.Until === null ? " with no end" : ` until ${instant(outcome.Until)}`}.`);
		if (outcome.ProviderStillBilling) {
			console.warn(
				"Warning: this account also has a subscription the billing provider will keep charging. "
				+ "A comp does not cancel it; cancel it in the provider's dashboard.",
			);
		}
	} else if (command.kind === "revoke") {
		const outcome = await billingService.revokeComplimentary(found.Id);
		if (outcome === "not_found") throw new Error(`Account ${found.Id} disappeared before the revoke.`);
		console.log(outcome === "revoked"
			? `Removed the complimentary plan from ${found.Email}.`
			: `${found.Email} had no complimentary plan; nothing changed.`);
	}

	const after = await userService.getUserById(found.Id);
	if (after !== null) console.log(describe(after));
}

main()
	.catch((error: unknown) => {
		console.error(`[billing:comp] ${error instanceof Error ? error.message : String(error)}`);
		process.exitCode = 1;
	})
	.finally(async () => {
		await db.$client.end();
	});
