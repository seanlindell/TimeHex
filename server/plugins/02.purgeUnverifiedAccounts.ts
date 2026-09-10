import { getContainer } from "#shared/injection/container";
import { UNVERIFIED_ACCOUNT_LIFETIME_MS } from "~~/app/utils/server/services/UserService";

/**
 * The scheduler for the stale-unverified-account sweep.
 *
 * The app has no scheduler, and a once-a-day job does not justify one: an
 * in-process interval needs no new dependency, no new authenticated endpoint,
 * and no cron entry a self-hosted deployment would have to be told to add.
 * Running several instances just means the sweep runs several times a day — an
 * account another instance already deleted is simply not found, and
 * `purgeStaleUnverifiedAccounts` re-checks every account under a row lock
 * before deleting it.
 */
const SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * How long after boot the first sweep runs.
 *
 * Not immediately: Nitro starts this plugin without waiting for `00.migrate` to
 * finish, so a sweep fired from the plugin body queries a schema that on a
 * fresh database does not exist yet — an alarming "relation users does not
 * exist" in the log of an otherwise healthy boot. Waiting also keeps a daily
 * job out of the way of the requests arriving right after a deploy.
 */
const SWEEP_STARTUP_DELAY_MS = 5 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The window to sweep with, in ms, or null to leave the sweep switched off.
 * Unset means the service's own seven-day window; `0` turns the sweep off,
 * because an operator has to be able to stop a job that deletes accounts
 * without waiting for a code change.
 */
function purgeWindowMs(): number | null {
	const configured = (process.env.UNVERIFIED_ACCOUNT_PURGE_DAYS ?? "").trim();
	if (configured.length === 0) return UNVERIFIED_ACCOUNT_LIFETIME_MS;

	const days = Number(configured);
	if (!Number.isFinite(days) || days < 0) {
		console.warn(
			`[purge] UNVERIFIED_ACCOUNT_PURGE_DAYS is "${configured}", which is not a number of days. Using the default window.`,
		);
		return UNVERIFIED_ACCOUNT_LIFETIME_MS;
	}

	// Whole milliseconds: the cutoff is compared against a bigint column, and a
	// fractional day (0.5 is a reasonable thing to type) would otherwise hand
	// PostgreSQL a parameter it cannot parse and silently fail every sweep.
	return days === 0 ? null : Math.round(days * DAY_MS);
}

export default defineNitroPlugin(() => {
	const windowMs = purgeWindowMs();
	if (windowMs === null) {
		console.log("[purge] UNVERIFIED_ACCOUNT_PURGE_DAYS is 0: stale unverified accounts will not be deleted.");
		return;
	}

	// An instance with no RESEND_API_KEY never sends a verification email, so
	// every password account on it is permanently unverified through no fault
	// of its owner. Sweeping there would delete the entire user table a week
	// after the deploy. "Unverified" only means anything where verifying is
	// possible.
	if (!isEmailDeliveryConfigured()) {
		console.log(
			"[purge] Email delivery is not configured, so no account can verify: stale unverified accounts will not be deleted.",
		);
		return;
	}

	const userService = getContainer().resolve("userService");

	const sweep = async () => {
		try {
			const deleted = await userService.purgeStaleUnverifiedAccounts(windowMs);
			if (deleted > 0) {
				console.log(`[purge] Deleted ${deleted} unverified account(s) past the verification window.`);
			}
		} catch (error) {
			// A failed sweep is not a reason to stop serving requests: the next
			// one picks the same accounts up again.
			console.error("[purge] Sweeping stale unverified accounts failed.", error);
		}
	};

	const startup = setTimeout(() => {
		void sweep();

		const timer = setInterval(sweep, SWEEP_INTERVAL_MS);
		timer.unref();
	}, SWEEP_STARTUP_DELAY_MS);

	// Neither timer should hold the process open: a job with hours to wait is
	// never a reason for a shutdown to hang.
	startup.unref();
});
