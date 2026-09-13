import { randomBytes } from "node:crypto";
import { DateTime } from "luxon";

/**
 * The timezone every browser context declares, and therefore the timezone every
 * account the suite creates is saved with (signup sends the browser's zone).
 *
 * It is the one zone that makes every read path agree: it is
 * `DEFAULT_TIMEZONE_NAME`, and it is what `TimezoneService.getTimezoneNameAt`
 * falls back to for timestamps before an account's first timezone change —
 * which, for an account that never changes it, is all of them. With any other
 * zone the history-based reads (bucket totals, heatmap) and the settings-based
 * reads (day summary, today's entries) would place a late-evening entry on
 * different days.
 */
export const ACCOUNT_TIMEZONE = "America/New_York";

/** A few random characters, so two tests in one account never pick the same name. */
export function uniqueSuffix(): string {
	return randomBytes(3).toString("hex");
}

/**
 * A catalog code the validation rules accept (`/^[A-Z0-9]{3,4}$/`) that no
 * other test in the account will have picked.
 */
export function uniqueCode(prefix: "B" | "T" | "G"): string {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
	let code = prefix;
	for (const byte of randomBytes(3)) {
		code += alphabet[byte % alphabet.length];
	}
	return code;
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
