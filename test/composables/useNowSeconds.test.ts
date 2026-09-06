import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { effectScope, ref, nextTick } from "vue";
import { useNowSeconds } from "~/composables/useNowSeconds";

const START_MS = Date.UTC(2026, 5, 13, 17, 0, 0);
const START_S = Math.floor(START_MS / 1000);

describe("useNowSeconds", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(START_MS);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	/** Runs `body` inside an effect scope, so watchers and timers can be disposed. */
	function inScope<T>(body: () => T): { value: T; stop: () => void } {
		const scope = effectScope();
		const value = scope.run(body)!;
		return { value, stop: () => scope.stop() };
	}

	it("advances once a second while active", async () => {
		const active = ref(true);
		const { value: now, stop } = inScope(() => useNowSeconds(active));

		expect(now.value).toBe(START_S);

		await vi.advanceTimersByTimeAsync(5000);

		expect(now.value).toBe(START_S + 5);

		stop();
	});

	// The bug this guards: a dialog that reads the clock once, as it opens, keeps
	// comparing against that instant. A split point chosen a few minutes into the
	// session then looks like it is in the future.
	it("keeps up with the clock rather than holding the value it started with", async () => {
		const active = ref(true);
		const { value: now, stop } = inScope(() => useNowSeconds(active));

		await vi.advanceTimersByTimeAsync(10 * 60 * 1000);

		const chosen = START_S + 8 * 60; // Picked eight minutes in, so already past.
		expect(chosen > now.value).toBe(false);

		stop();
	});

	it("does not tick while inactive", async () => {
		const active = ref(false);
		const { value: now, stop } = inScope(() => useNowSeconds(active));

		await vi.advanceTimersByTimeAsync(5000);

		expect(now.value).toBe(START_S);

		stop();
	});

	it("re-reads the clock when it becomes active, then ticks", async () => {
		const active = ref(false);
		const { value: now, stop } = inScope(() => useNowSeconds(active));

		await vi.advanceTimersByTimeAsync(60_000);
		active.value = true;
		await nextTick();

		expect(now.value).toBe(START_S + 60);

		await vi.advanceTimersByTimeAsync(2000);

		expect(now.value).toBe(START_S + 62);

		stop();
	});

	it("stops ticking when it goes inactive again", async () => {
		const active = ref(true);
		const { value: now, stop } = inScope(() => useNowSeconds(active));

		await vi.advanceTimersByTimeAsync(3000);
		active.value = false;
		await nextTick();
		await vi.advanceTimersByTimeAsync(60_000);

		expect(now.value).toBe(START_S + 3);

		stop();
	});

	it("clears its timer when the scope is disposed", async () => {
		const active = ref(true);
		const { value: now, stop } = inScope(() => useNowSeconds(active));

		stop();
		await vi.advanceTimersByTimeAsync(60_000);

		expect(now.value).toBe(START_S);
		expect(vi.getTimerCount()).toBe(0);
	});
});
