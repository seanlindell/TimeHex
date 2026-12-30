import { randomBytes } from "node:crypto";
import { DateTime } from "luxon";

/**
 * The timezone every browser context declares, and therefore the timezone every
 * account the suite creates is saved with (signup sends the browser's zone).
 *
 * Keep browser "today" and the saved account zone aligned. Signup also seeds
 * this zone into history, so historical reports use the same civil clock.
 */
export const ACCOUNT_TIMEZONE = "America/New_York";

/** A few random characters, so two tests in one account never pick the same name. */
export function uniqueSuffix(): string {
	return randomBytes(3).toString("hex");
}

/**
 * The codes this worker has handed out. The worker's account is signed up in
 * this process and lives as long as it does, so remembering them here is
 * remembering every code the account holds.
 */
const issuedCodes = new Set<string>();

/**
 * A catalog code the validation rules accept (`/^[A-Z0-9]{3,4}$/`) that no
 * other test in the account will have picked.
 *
 * Three random characters leave 39,304 codes, and the app accepts two buckets
 * with one code, so a repeat is checked for, not left to chance: a quick entry
 * typing a code two buckets share is refused as ambiguous.
 */
export function uniqueCode(prefix: "B" | "T" | "G" | "C"): string {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
	for (let attempt = 0; attempt < 1000; attempt++) {
		let code = prefix;
		for (const byte of randomBytes(3)) {
			code += alphabet[byte % alphabet.length];
		}
		if (!issuedCodes.has(code)) {
			issuedCodes.add(code);
			return code;
		}
	}
	throw new Error(`This worker has used nearly every ${prefix} code; give the account fewer catalog items.`);
}

/** Now, on the account's clock. */
export function accountNow(): DateTime {
	return DateTime.now().setZone(ACCOUNT_TIMEZONE);
}

/** Today's `yyyy-MM-dd` on the account's clock — the `/day/<date>` the app links to. */
export function accountToday(): string {
	return accountNow().toISODate()!;
}

/**
 * Epoch seconds for a wall-clock time on the account's calendar, `daysAgo`
 * days back. Entries created from these land on a predictable day summary
 * whatever the host machine's zone is.
 */
export function accountTime(daysAgo: number, hour: number, minute = 0): number {
	return Math.floor(accountNow().minus({ days: daysAgo }).set({ hour, minute, second: 0, millisecond: 0 }).toSeconds());
}
