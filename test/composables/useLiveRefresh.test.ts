import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref, type Ref } from "vue";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

// #292: a timer started, stopped or switched on another device refreshes the
// whole page once, not just the header, and this tab's own refresh is not
// taken for news from elsewhere.

const states = new Map<string, Ref<unknown>>();
vi.stubGlobal("useState", (key: string, init: () => unknown) => {
	if (!states.has(key)) states.set(key, ref(init()));
	return states.get(key);
});
const refreshNuxtData = vi.fn(async () => {});
vi.stubGlobal("refreshNuxtData", refreshNuxtData);

const { useLiveRefresh } = await import("~/composables/useLiveRefresh");

function flow(id: number | null, start: number | null): CurrentFlowView {
	return {
		Id: id, StartTime: start, Duration: 0, Description: null, TimeBucketId: id, TimeBucketName: null,
		TimeBucketCode: null, TimeBucketColor: null, Code: null, TextVersion: null, IsRunning: id != null, Tags: [],
	};
}

describe("useLiveRefresh", () => {
	beforeEach(() => {
		states.clear();
		refreshNuxtData.mockClear();
	});

	it("takes the first read as the baseline", () => {
		useLiveRefresh().noteFlow(flow(1, 100));
		expect(refreshNuxtData).not.toHaveBeenCalled();
	});

	it.each([
		["stopped", flow(null, null)],
		["switched", flow(2, 500)],
		["split (restarted)", flow(1, 300)],
		["moved to another bucket in place", { ...flow(1, 100), TimeBucketId: 9 }],
	])("refreshes the page once when the timer was %s elsewhere", (_change, next) => {
		const live = useLiveRefresh();
		live.noteFlow(flow(1, 100));
		live.noteFlow(next);
		// The header and the banner both read it: one refresh between them.
		useLiveRefresh().noteFlow(next);
		expect(refreshNuxtData).toHaveBeenCalledTimes(1);
	});

	it("ignores reads of the same timer and failed ones", () => {
		const live = useLiveRefresh();
		live.noteFlow(flow(1, 100));
		live.noteFlow(flow(1, 100));
		live.noteFlow(null);
		expect(refreshNuxtData).not.toHaveBeenCalled();
	});

	it("takes a read sent with a page-wide refresh to be part of it", () => {
		const live = useLiveRefresh();
		live.noteFlow(flow(1, 100));
		live.lastFullRefresh.value = 10_000;
		live.noteFlow(flow(null, null), 10_050);
		expect(refreshNuxtData).not.toHaveBeenCalled();
	});

	// Review pass 1: a change seen by a later poll is news, even a few
	// seconds after a refresh; dropping it would leave the page stale for good.
	it("refreshes for a change a later poll sees, shortly after a refresh", () => {
		const live = useLiveRefresh();
		live.noteFlow(flow(1, 100));
		live.lastFullRefresh.value = 10_000;
		live.noteFlow(flow(null, null), 13_000);
		expect(refreshNuxtData).toHaveBeenCalledTimes(1);
	});
});
