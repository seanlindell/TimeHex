import { ref, watch, onScopeDispose, type Ref } from "vue";

/**
 * Unix seconds, ticking once a second while `active` is true and frozen while
 * it is false.
 *
 * A dialog that reads the clock once, as it opens, is wrong by however long the
 * user then spends in it: a "5 minutes ago" button drifts to 5 minutes before
 * the dialog opened, and a validator comparing against that instant starts
 * rejecting times that have since passed. Gating the tick on `active` keeps an
 * idle page free of timers, which is the complaint behind #142.
 */
export function useNowSeconds(
	active: Ref<boolean>,
	readSeconds = () => Math.floor(Date.now() / 1000),
): Ref<number> {
	const nowSeconds = ref(readSeconds());
	let timer: ReturnType<typeof setInterval> | null = null;

	function stop() {
		if (timer == null) return;

		clearInterval(timer);
		timer = null;
	}

	function start() {
		// Read once up front, so a caller seeding state from this in the same
		// tick as the dialog opening gets the current instant, not the one from
		// whenever the tick last ran.
		nowSeconds.value = readSeconds();

		if (timer != null) return;

		timer = setInterval(() => {
			nowSeconds.value = readSeconds();
		}, 1000);
	}

	watch(active, (isActive) => {
		if (isActive) start();
		else stop();
	}, { immediate: true });

	onScopeDispose(stop);

	return nowSeconds;
}
