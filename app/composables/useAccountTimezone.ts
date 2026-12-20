import { DateTime, type DateObjectUnits } from "luxon";
import fromObjectInZone from "~/utils/fromObjectInZone";
import type { UserTimezoneView } from "~~/shared/types/view/UserTimezoneView";

/** Shared `useFetch` key, so every caller reuses one request per app load. */
const ACCOUNT_TIMEZONE_KEY = "account-timezone";

/**
 * The account's saved IANA timezone, and helpers for resolving dates in it.
 *
 * The server defines a "day" in the account's timezone (`EntryService`), so any
 * component deriving a date from `DateTime.now()` or `DateTime.fromSeconds()`
 * silently uses the *browser's* zone instead and can disagree with the data it
 * is labelling. Go through this composable rather than reaching for Luxon's
 * defaults.
 *
 * The fetch is keyed, so components sharing a page issue one request between
 * them. When the SSR pass renders these components the value arrives in the
 * payload and the first paint is already correct; otherwise it is fetched once
 * on the client and the helpers fall back to the browser's zone until it lands.
 *
 * If the timezone is unknown — logged out, not yet loaded, or the request
 * failed — the helpers fall back to the browser's zone, which is the current
 * behaviour and the closest available guess. Failures stay silent: this is
 * background context for other components, not an action the user took.
 */
export function useAccountTimezone() {
	const { loggedIn } = useUserSession();

	const { data, status, refresh } = useFetch<UserTimezoneView | null>("/api/user/timezone", {
		key: ACCOUNT_TIMEZONE_KEY,
		// The endpoint requires auth; asking while logged out is a guaranteed 401.
		immediate: loggedIn.value,
		// Deliberately no `default`: while hydrating, Nuxt skips the initial fetch
		// for any key whose data is already something other than `undefined`, and a
		// default counts. With one, a page whose SSR pass never populated the
		// payload (this component tree renders client-side only) hydrated to the
		// default and then never asked the server at all — every caller silently
		// fell back to the browser's zone. `undefined` and `null` both mean
		// "unknown" to the readers below, so nothing else needs the distinction.
		// Several components in the default layout call this during one SSR pass.
		// Nuxt's default `cancel` would have each one abort the in-flight request
		// and start its own; `defer` makes them await the first instead.
		dedupe: "defer",
	});

	// A session can begin after the first render (logging in without a full page
	// load), which is the one case where the skipped fetch above needs redoing.
	watch(loggedIn, (isLoggedIn) => {
		if (isLoggedIn && data.value == null) refresh();
	});

	// Goes up when the account's date changes under an open page
	// (`LiveDataRefresh`). `now()` reads it, so a computed deriving "today" or
	// "this month" from `now()` recomputes then, rather than keeping the day
	// the page opened on (#292).
	const dayTick = useState<number>("account-day-tick", () => 0);

	/** The saved IANA name, or `null` while unknown. */
	const timezone = computed(() => data.value?.TimezoneName ?? null);

	/**
	 * Re-resolves `dateTime` in the account's zone, keeping the same instant.
	 * Returns it untouched when the zone is unknown, or when the saved name
	 * isn't a zone Luxon accepts — a bad value in the database should not turn
	 * every timestamp on the page into "Invalid DateTime".
	 */
	function inAccountZone(dateTime: DateTime): DateTime {
		if (timezone.value == null) return dateTime;

		const zoned = dateTime.setZone(timezone.value);
		return zoned.isValid ? zoned : dateTime;
	}

	/** "Now", in the account's zone. Read in a computed, it follows the day over (see `dayTick`). */
	function now(): DateTime {
		void dayTick.value;
		return inAccountZone(DateTime.now());
	}

	/** Recomputes everything derived from `now()`: the account's day has changed. */
	function noteDayChange(): void {
		dayTick.value++;
	}

	/** A unix-seconds timestamp from the API, in the account's zone. */
	function fromSeconds(seconds: number): DateTime {
		return inAccountZone(DateTime.fromSeconds(seconds));
	}

	/**
	 * A wall clock the user typed — year/month/day/hour/… — read as a time in the
	 * account's zone. The write-side counterpart to `fromSeconds`: the same units
	 * that came out of it go back in and produce the instant they were read from.
	 *
	 * `preferredOffset` disambiguates the hour a zone repeats when its clocks go
	 * back; callers editing an existing timestamp should pass its offset. See
	 * `fromObjectInZone`.
	 */
	function fromObject(values: DateObjectUnits, preferredOffset?: number): DateTime {
		if (timezone.value == null) return DateTime.invalid("unknown account timezone");
		// Match the read fallback for a zone this browser cannot use (#266).
		// A skipped wall time in a supported zone must stay invalid.
		const zoned = fromObjectInZone(values, timezone.value, preferredOffset);
		return zoned.invalidReason === "unsupported zone"
			? fromObjectInZone(values, "local", preferredOffset)
			: zoned;
	}

	/**
	 * Resolves once the zone is known — or once it is known that it will not be,
	 * because the request failed or nobody is logged in to ask about. Callers
	 * that *seed* a value from the zone rather than re-deriving it when the zone
	 * lands should await this first; seeding early and correcting late writes the
	 * browser's answer into state that outlives the correction.
	 */
	async function whenLoaded(): Promise<void> {
		// "idle" means the fetch was never started, so there is nothing to await.
		if (status.value !== "pending") return;

		await new Promise<void>((resolve) => {
			const stop = watch(status, (value) => {
				if (value === "pending") return;
				stop();
				resolve();
			});
		});
	}

	/** Today's `yyyy-MM-dd` in the account's zone, as the `/day/:date` routes expect. */
	const todayDateString = computed(() => now().toFormat("yyyy-MM-dd"));

	return {
		/** The raw view, for callers that need to distinguish "no record" from "no name". */
		timezoneView: data,
		status,
		timezone,
		todayDateString,
		inAccountZone,
		now,
		fromSeconds,
		fromObject,
		whenLoaded,
		noteDayChange,
		/**
		 * Re-reads the saved timezone. Call this after changing it, since the
		 * cached value outlives a client-side navigation and every consumer would
		 * otherwise keep rendering the old zone until a full reload.
		 */
		refresh,
	};
}
