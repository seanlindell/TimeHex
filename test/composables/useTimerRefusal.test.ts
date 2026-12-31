import { describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref } from "vue";
import type { Tag } from "~~/shared/types/service/Tag";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { TagCatalogRead } from "~/composables/useTimerRefusal";

// Review pass 2 of flow-clients: the header's timer reads are ordered by when
// they started, and a deleted tag leaves a selection whenever a catalog read
// succeeds, even after a failed one.

const notifyError = vi.fn();
vi.mock("~/composables/useApi", () => ({ useApi: () => ({ notifyError }) }));
vi.stubGlobal("refreshNuxtData", vi.fn(async () => {}));

const { useDroppedTags, useTimerReads, useTimerRefusal } = await import("~/composables/useTimerRefusal");

function flow(id: number | null, start: number | null): CurrentFlowView {
	return {
		Id: id, StartTime: start, Duration: 0, Description: null, TimeBucketId: id, TimeBucketName: null,
		TimeBucketCode: null, TimeBucketColor: null, Code: null, TextVersion: null, IsRunning: id != null, Tags: [],
	};
}

function tag(id: number, name: string): Tag {
	return { Id: id, Name: name } as Tag;
}

describe("useTimerReads", () => {
	it("drops an answer that arrives after a newer one has been shown", () => {
		const timer = useTimerReads();
		const older = timer.begin();
		const newer = timer.begin();

		timer.adopt(flow(2, 200), newer);
		timer.adopt(flow(1, 100), older);

		expect(timer.shown.value?.Id).toBe(2);
	});

	it("clears shown on reset and drops any slow read started before the reset", () => {
		const timer = useTimerReads();
		const staleFromOldAccount = timer.begin();
		timer.adopt(flow(1, 100), staleFromOldAccount);

		const inFlightFromOldAccount = timer.begin();
		timer.reset();
		expect(timer.shown.value).toBeNull();

		// Slow response from the old account arrives after logout: ignored.
		timer.adopt(flow(1, 100), inFlightFromOldAccount);
		expect(timer.shown.value).toBeNull();

		// A fresh read for the next account still works.
		const nextAccountRead = timer.begin();
		timer.adopt(flow(9, 900), nextAccountRead);
		expect(timer.shown.value?.Id).toBe(9);
	});
});

describe("useTimerRefusal", () => {
	it("leaves a newer timer on screen when its own read arrives late", async () => {
		let answer!: (view: CurrentFlowView) => void;
		vi.stubGlobal("$fetch", vi.fn(() => new Promise<CurrentFlowView>((resolve) => { answer = resolve; })));
		const timer = useTimerReads();
		timer.adopt(flow(1, 100), timer.begin());
		const report = useTimerRefusal(timer);

		const reported = report({ Id: 1, StartTime: 100 }, "Couldn't split timer", "Could not split flow");
		// Meanwhile the user switched, and the header read the new timer.
		timer.adopt(flow(2, 200), timer.begin());
		answer(flow(1, 100));
		await reported;

		expect(timer.shown.value?.Id).toBe(2);
	});

	it("keeps the header's timer when its read fails", async () => {
		vi.stubGlobal("$fetch", vi.fn(async () => { throw new Error("offline"); }));
		const timer = useTimerReads();
		timer.adopt(flow(1, 100), timer.begin());

		await useTimerRefusal(timer)({ Id: 1, StartTime: 100 }, "Couldn't split timer", "Could not split flow");

		expect(timer.shown.value?.Id).toBe(1);
		expect(notifyError).toHaveBeenLastCalledWith("Could not split flow", "Couldn't split timer");
	});

	// The dialog that was refused ignores its button until the report is done,
	// so waiting for the page would drop a retry without a word.
	it("does not wait for the page's refresh, so a retry is taken at once", async () => {
		vi.stubGlobal("$fetch", vi.fn(async () => flow(1, 100)));
		const refresh = vi.fn(() => new Promise<void>(() => {}));
		vi.stubGlobal("refreshNuxtData", refresh);
		try {
			const report = useTimerRefusal(useTimerReads())(null, "Couldn't start timer", "Could not start flow", "none");
			const outcome = await Promise.race([report.then(() => "reported"), new Promise((resolve) => { setTimeout(resolve, 50, "still waiting"); })]);

			expect(outcome).toBe("reported");
			expect(refresh).toHaveBeenCalledOnce();
		} finally {
			vi.stubGlobal("refreshNuxtData", vi.fn(async () => {}));
		}
	});

	it("says the timer changed when a guarded action's timer was replaced", async () => {
		vi.stubGlobal("$fetch", vi.fn(async () => flow(2, 200)));
		const timer = useTimerReads();
		timer.adopt(flow(1, 100), timer.begin());

		await useTimerRefusal(timer)({ Id: 1, StartTime: 100 }, "Couldn't split timer", "Could not split flow");

		expect(notifyError).toHaveBeenLastCalledWith(expect.stringContaining("The timer changed in another tab"), "Couldn't split timer");
		expect(timer.shown.value?.Id).toBe(2);
	});

	// Start, Switch and Stop send no guard: the server acted on (or refused)
	// whatever was running, so a different timer is not the reason.
	it("shows the server's reason for an unguarded action even when the timer changed", async () => {
		vi.stubGlobal("$fetch", vi.fn(async () => flow(2, 200)));
		const timer = useTimerReads();
		timer.adopt(flow(1, 100), timer.begin());

		await useTimerRefusal(timer)({ Id: 1, StartTime: 100 }, "Couldn't switch timer", "One of the tags no longer exists", "none");

		expect(notifyError).toHaveBeenLastCalledWith("One of the tags no longer exists", "Couldn't switch timer");
		expect(timer.shown.value?.Id, "the header still catches up").toBe(2);
	});
});

describe("useDroppedTags", () => {
	/** A tag list requested now, after the dialog opened. */
	function fresh(tags: Tag[]): TagCatalogRead {
		return { tags, requestedAt: performance.now() + 1 };
	}

	it("drops a deleted tag when a catalog read succeeds after a failed one", async () => {
		const catalog = ref<TagCatalogRead | null | undefined>(fresh([tag(7, "Deep")]));
		const selection = ref([7]);
		const baseline = ref([7]);
		const scope = effectScope();
		scope.run(() => useDroppedTags(() => catalog.value, ref(true), selection, baseline));

		catalog.value = undefined; // the refresh failed: proves nothing
		await nextTick();
		expect(selection.value).toEqual([7]);

		catalog.value = fresh([]); // the retry succeeded, without the tag
		await nextTick();
		expect(selection.value).toEqual([]);
		expect(baseline.value).toEqual([]);
		expect(notifyError).toHaveBeenLastCalledWith(expect.stringContaining("Deep"), "Tags changed");
		scope.stop();
	});

	it("ignores a list requested before the dialog opened", async () => {
		notifyError.mockClear();
		const catalog = ref<TagCatalogRead | null | undefined>(null);
		const selection = ref<number[]>([]);
		const baseline = ref<number[]>([]);
		const open = ref(false);
		const scope = effectScope();
		scope.run(() => useDroppedTags(() => catalog.value, open, selection, baseline));

		// Asked for before tag 9 was created and put on the timer elsewhere.
		const requestedAt = performance.now();
		open.value = true;
		await nextTick();
		selection.value = [9];
		baseline.value = [9];
		catalog.value = { tags: [tag(7, "Deep")], requestedAt };
		await nextTick();

		expect(selection.value).toEqual([9]);
		expect(baseline.value).toEqual([9]);
		expect(notifyError).not.toHaveBeenCalled();
		scope.stop();
	});

	it("says nothing while the dialog is closed", async () => {
		notifyError.mockClear();
		const catalog = ref<TagCatalogRead | null | undefined>(fresh([tag(7, "Deep")]));
		const selection = ref([7]);
		const scope = effectScope();
		scope.run(() => useDroppedTags(() => catalog.value, ref(false), selection));

		catalog.value = fresh([]); // deleted on the tags page, with no timer dialog open
		await nextTick();

		expect(notifyError).not.toHaveBeenCalled();
		scope.stop();
	});

	it("keeps tags that still exist", async () => {
		const catalog = ref<TagCatalogRead | null | undefined>(fresh([tag(7, "Deep"), tag(8, "Calls")]));
		const selection = ref([7, 8]);
		const scope = effectScope();
		scope.run(() => useDroppedTags(() => catalog.value, ref(true), selection));

		catalog.value = fresh([tag(8, "Calls")]);
		await nextTick();

		expect(selection.value).toEqual([8]);
		scope.stop();
	});
});
