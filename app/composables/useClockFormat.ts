import { chosenHourCycle, DEFAULT_CLOCK_FORMAT, localeHourCycle, type HourCycle } from "~~/shared/utils/clockFormat";

/**
 * The account's 12-hour / 24-hour clock setting (#356). Show a time of day
 * with `formatClock` and one of the clocks below, never with a pattern or a
 * Luxon preset of its own. The two functions are reactive: call them in a
 * template or a computed.
 */
export function useClockFormat() {
	const { settings } = useAccountSettings();

	/** The clock the account chose; undefined under Automatic, or until the settings load. */
	const chosen = computed(() => chosenHourCycle(settings.value?.ClockFormat ?? DEFAULT_CLOCK_FORMAT));

	/** The clock to use where Automatic means `automatic`: what that place has always shown. */
	function hourCycle(automatic: HourCycle): HourCycle {
		return chosen.value ?? automatic;
	}

	/** The clock to use where Automatic follows the reader's locale. Only in what the server never renders. */
	function localClock(): HourCycle {
		return chosen.value ?? localeHourCycle();
	}

	return { chosen, hourCycle, localClock };
}
