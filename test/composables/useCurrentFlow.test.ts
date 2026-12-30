import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, watch } from "vue";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

function flow(id: number | null, start: number | null): CurrentFlowView {
	return {
		Id: id, StartTime: start, Duration: 10, Description: null, TimeBucketId: id, TimeBucketName: null,
		TimeBucketCode: null, TimeBucketColor: null, Code: null, TextVersion: null, IsRunning: id != null, Tags: [],
	};
}

type FetchOptions = {
	key: string;
	dedupe?: "cancel" | "defer";
	getCachedData?: (key: string, nuxtApp: unknown, ctx: { cause: string }) => unknown;
	onRequest?: () => void;
	onResponse?: (ctx: { response: { ok: boolean } }) => void;
	onRequestError?: () => void;
	onResponseError?: () => void;
};

let currentNuxtApp: { isHydrating: boolean; payload: { data: Record<string, unknown> } };
const loggedIn = ref(true);
const clearNuxtData = vi.fn();
const capturedCalls: FetchOptions[] = [];
const fetchData = ref<CurrentFlowView | null | undefined>(undefined);
const refreshMock = vi.fn(async (_opts?: { dedupe?: string }) => {});

vi.stubGlobal("watch", watch);
vi.stubGlobal("useNuxtApp", () => currentNuxtApp);
vi.stubGlobal("useUserSession", () => ({ loggedIn }));
vi.stubGlobal("clearNuxtData", clearNuxtData);
vi.stubGlobal("useFetch", (_url: string, opts: FetchOptions) => {
	capturedCalls.push(opts);
	const result = {
		data: fetchData,
		error: ref(null),
		refresh: refreshMock,
	};
	return Object.assign(Promise.resolve(result), result);
});

const { CURRENT_FLOW_KEY, useCurrentFlow } = await import("~/composables/useCurrentFlow");
const { getInitialSsrCachedData } = await import("~/utils/ssrCachedData");

describe("useCurrentFlow", () => {
	beforeEach(() => {
		currentNuxtApp = { isHydrating: false, payload: { data: {} } };
		loggedIn.value = true;
		fetchData.value = undefined;
		capturedCalls.length = 0;
		refreshMock.mockClear();
		clearNuxtData.mockClear();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("shares one key and per-app TimerReads store across multiple callers", async () => {
		const first = await useCurrentFlow();
		const second = await useCurrentFlow();

		expect(capturedCalls.map((c) => c.key)).toEqual([CURRENT_FLOW_KEY, CURRENT_FLOW_KEY]);
		expect(first.timer).toBe(second.timer);
		expect(first.shown).toBe(second.shown);
	});

	it("keeps cancel as default dedupe, and defers a second setup while the first is in flight", async () => {
		await useCurrentFlow();
		expect(capturedCalls[0]!.dedupe).toBe("cancel");

		capturedCalls[0]!.onRequest?.();
		await useCurrentFlow();
		expect(capturedCalls[1]!.dedupe).toBe("defer");

		capturedCalls[0]!.onResponse?.({ response: { ok: true } });
		await useCurrentFlow();
		expect(capturedCalls[2]!.dedupe).toBe("cancel");
	});

	it("keeps shown on a failed poll while updating on successful reads", async () => {
		const { shown } = await useCurrentFlow();
		const opts = capturedCalls[0]!;

		opts.onRequest?.();
		fetchData.value = flow(5, 1000);
		await nextTick();
		opts.onResponse?.({ response: { ok: true } });
		expect(shown.value?.Id).toBe(5);

		// Failed poll clears Nuxt's data ref, but `shown` holds the last good flow.
		opts.onRequest?.();
		fetchData.value = undefined;
		await nextTick();
		opts.onResponseError?.();
		expect(shown.value?.Id).toBe(5);
	});

	it("skips a background poll within 5s of a successful read, but never after a failure", async () => {
		let nowMs = 10_000;
		vi.spyOn(performance, "now").mockImplementation(() => nowMs);
		const { poll, refresh } = await useCurrentFlow();
		const opts = capturedCalls[0]!;

		// First poll always runs.
		await poll();
		expect(refreshMock).toHaveBeenCalledTimes(1);
		expect(refreshMock).toHaveBeenLastCalledWith({ dedupe: "defer" });

		// Simulate that read succeeding at t=10_000.
		opts.onRequest?.();
		opts.onResponse?.({ response: { ok: true } });

		// 2s later: background poll skips.
		nowMs = 12_000;
		await poll();
		expect(refreshMock).toHaveBeenCalledTimes(1);

		// Explicit refresh (e.g. visibilitychange) never skips.
		await refresh({ dedupe: "cancel" });
		expect(refreshMock).toHaveBeenCalledTimes(2);

		// 5s after start: background poll runs again.
		nowMs = 15_000;
		await poll();
		expect(refreshMock).toHaveBeenCalledTimes(3);

		// A failed read does not suppress the next poll.
		nowMs = 20_000;
		opts.onRequest?.();
		opts.onResponse?.({ response: { ok: false } });
		nowMs = 21_000;
		await poll();
		expect(refreshMock).toHaveBeenCalledTimes(4);
	});

	it("clears shown and advances read counters monotonically on logout", async () => {
		const { shown, timer } = await useCurrentFlow();
		const staleInFlight = timer.begin();
		timer.adopt(flow(3, 300), timer.begin());
		expect(shown.value?.Id).toBe(3);

		loggedIn.value = false;
		await nextTick();

		expect(shown.value).toBeNull();
		expect(clearNuxtData).toHaveBeenCalledWith(CURRENT_FLOW_KEY);
		// Late response from the logged-out account is ignored.
		timer.adopt(flow(3, 300), staleInFlight);
		expect(shown.value).toBeNull();
	});

	it("disposes its data watcher when the calling component scope stops", async () => {
		const scope = effectScope();
		const call = scope.run(() => useCurrentFlow())!;
		const { timer } = await call;
		const adoptSpy = vi.spyOn(timer, "adopt");

		fetchData.value = flow(1, 100);
		await nextTick();
		expect(adoptSpy).toHaveBeenCalledTimes(1);

		scope.stop();
		fetchData.value = flow(2, 200);
		await nextTick();
		expect(adoptSpy).toHaveBeenCalledTimes(1);
	});

	it("returns SSR payload only for initial hydration/server reads, not later client navigations", () => {
		const app = { isHydrating: true, payload: { data: { [CURRENT_FLOW_KEY]: flow(1, 100) } } };
		expect(getInitialSsrCachedData(CURRENT_FLOW_KEY, app as never, { cause: "initial" })).toEqual(flow(1, 100));
		expect(getInitialSsrCachedData(CURRENT_FLOW_KEY, app as never, { cause: "refresh:hook" })).toBeUndefined();

		app.isHydrating = false;
		expect(getInitialSsrCachedData(CURRENT_FLOW_KEY, app as never, { cause: "initial" })).toBeUndefined();
	});
});
