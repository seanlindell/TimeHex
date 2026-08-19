/** @vitest-environment happy-dom */

import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { computed, defineComponent, nextTick, ref, watch } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CurrentFlow from "~~/app/components/CurrentFlow.vue";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

vi.mock("@vueuse/core", async () => {
	const { ref } = await import("vue");
	return {
		useTimestamp: () => ref(1_770_000_000_000),
		useIntervalFn: vi.fn(),
	};
});

type CurrentFlowSetup = {
	chosenTagIds: number[];
	currentTab: string;
	description: string;
	open: boolean;
	replaceTimerBucket: (bucketId: number) => Promise<void>;
	startNewTimer: (bucketId: number) => Promise<void>;
	stopFlow: () => Promise<void>;
	updateSubmitted: boolean;
};

const runningFlow = (tagIds: number[], description: string | null = "Existing"): CurrentFlowView => ({
	Id: 12,
	StartTime: 1_770_000_000,
	Duration: 60,
	Description: description,
	TimeBucketId: 1,
	TimeBucketName: "Deep Work",
	TimeBucketCode: "DW",
	TimeBucketColor: "#22c55e",
	Code: "DW",
	TextVersion: null,
	IsRunning: true,
	Tags: tagIds,
});

describe("CurrentFlow", () => {
	let flow: ReturnType<typeof ref<CurrentFlowView>>;
	let fetchAction: ReturnType<typeof vi.fn>;
	let notifyError: ReturnType<typeof vi.fn>;
	let refreshNuxtData: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		flow = ref(runningFlow([8, 9]));
		fetchAction = vi.fn().mockResolvedValue({ Success: true, Message: "Flow updated", ResponseObject: null });
		notifyError = vi.fn();
		refreshNuxtData = vi.fn().mockResolvedValue(undefined);

		vi.stubGlobal("ref", ref);
		vi.stubGlobal("computed", computed);
		vi.stubGlobal("watch", watch);
		vi.stubGlobal("defineShortcuts", vi.fn());
		vi.stubGlobal("formatFlowDuration", vi.fn(() => "01:00"));
		vi.stubGlobal("refreshNuxtData", refreshNuxtData);
		vi.stubGlobal("$fetch", fetchAction);
		vi.stubGlobal("useApi", () => ({
			run: async <T>(action: () => Promise<T>, options: { errorTitle?: string } = {}) => {
				try {
					return await action();
				}
				catch (error) {
					notifyError(error, options.errorTitle);
					return undefined;
				}
			},
			watchFetchError: vi.fn(),
			notifyError,
		}));
		vi.stubGlobal("useFetch", (url: string) => {
			if (url === "/api/flow/current") {
				return { data: flow, refresh: vi.fn(), error: ref(null) };
			}

			return { data: ref([]), error: ref(null) };
		});
	});

	async function mountCurrentFlow(): Promise<{ wrapper: VueWrapper; setup: CurrentFlowSetup }> {
		const Harness = defineComponent({
			components: { CurrentFlow },
			template: "<Suspense><CurrentFlow /></Suspense>",
		});
		const harness = mount(Harness, {
			global: {
				stubs: {
					BucketSelector: true,
					ClientOnly: { template: "<div><slot /></div>" },
					Icon: true,
					UPopover: true,
					UInput: true,
					USelect: true,
					UTabs: true,
				},
			},
		});

		await flushPromises();
		const wrapper = harness.findComponent(CurrentFlow);
		expect(wrapper.exists()).toBe(true);

		return {
			wrapper,
			setup: wrapper.vm.$.setupState as CurrentFlowSetup,
		};
	}

	async function closeAdjustedFlowWithTags(nextTagIds: number[]): Promise<void> {
		const { setup } = await mountCurrentFlow();

		setup.open = true;
		await nextTick();
		setup.currentTab = "1";
		await nextTick();
		setup.chosenTagIds = nextTagIds;
		setup.open = false;
		await nextTick();
		await flushPromises();
	}

	it.each([
		{ name: "clearing the final tag", current: [9], next: [] },
		{ name: "a same-count replacement", current: [8], next: [9] },
	])("submits $name", async ({ current, next }) => {
		flow.value = runningFlow(current);

		await closeAdjustedFlowWithTags(next);

		expect(fetchAction).toHaveBeenCalledWith(
			"/api/flow/replace",
			expect.objectContaining({
				body: expect.objectContaining({ newTags: next }),
			}),
		);
	});

	it.each([
		{ name: "reordered", next: [9, 8] },
		{ name: "duplicate", next: [8, 9, 8] },
	])("does not submit an unchanged $name tag set", async ({ next }) => {
		await closeAdjustedFlowWithTags(next);

		expect(fetchAction).not.toHaveBeenCalled();
	});

	it("surfaces domain failures without resubmitting the rejected adjustment on close", async () => {
		fetchAction.mockResolvedValue({ Success: false, Message: "Could not update flow", ResponseObject: null });
		const { setup } = await mountCurrentFlow();
		setup.open = true;
		await nextTick();
		setup.currentTab = "1";
		await nextTick();
		setup.description = "Changed";
		setup.chosenTagIds = [9];

		await setup.replaceTimerBucket(2);

		expect(notifyError).toHaveBeenCalledWith(expect.any(Error), "Couldn't update timer");
		expect(refreshNuxtData).not.toHaveBeenCalled();
		expect(setup.open).toBe(true);
		expect(setup.updateSubmitted).toBe(false);

		setup.open = false;
		await nextTick();
		await flushPromises();
		expect(fetchAction).toHaveBeenCalledOnce();
	});

	it("allows a new edit to submit after a rejected bucket adjustment", async () => {
		fetchAction.mockResolvedValue({ Success: false, Message: "Could not update flow", ResponseObject: null });
		const { setup } = await mountCurrentFlow();
		setup.open = true;
		await nextTick();
		setup.currentTab = "1";
		await nextTick();
		setup.description = "Rejected edit";

		await setup.replaceTimerBucket(2);
		setup.description = "New edit";
		await nextTick();
		setup.open = false;
		await nextTick();
		await flushPromises();

		expect(fetchAction).toHaveBeenCalledTimes(2);
		expect(fetchAction).toHaveBeenLastCalledWith(
			"/api/flow/replace",
			expect.objectContaining({
				body: expect.objectContaining({ description: "New edit", timeBucketId: 1 }),
			}),
		);
	});

	it("closes a successful bucket adjustment before refreshing page data", async () => {
		const { setup } = await mountCurrentFlow();
		setup.open = true;
		await nextTick();
		refreshNuxtData.mockImplementation(async () => {
			expect(setup.open).toBe(false);
		});

		await setup.replaceTimerBucket(2);

		expect(refreshNuxtData).toHaveBeenCalledOnce();
	});

	it("re-enables editing when starting a timer is rejected", async () => {
		fetchAction.mockResolvedValue({ Success: false, Message: "Could not start flow", ResponseObject: null });
		const { setup } = await mountCurrentFlow();
		setup.open = true;
		await nextTick();

		await setup.startNewTimer(2);

		expect(setup.open).toBe(true);
		expect(setup.updateSubmitted).toBe(false);
		expect(refreshNuxtData).not.toHaveBeenCalled();
	});

	it("refreshes a stale timer after stop reports it was already gone", async () => {
		fetchAction.mockResolvedValue({ Success: false, Message: "No flows found", ResponseObject: null });
		const { setup } = await mountCurrentFlow();

		await setup.stopFlow();

		expect(notifyError).toHaveBeenCalledWith(expect.any(Error), "Couldn't stop timer");
		expect(refreshNuxtData).toHaveBeenCalledOnce();
	});

	it("does not send a second stop while one is in flight", async () => {
		let resolveStop!: (result: { Success: boolean; Message: string; ResponseObject: null }) => void;
		fetchAction.mockReturnValue(new Promise((resolve) => {
			resolveStop = resolve;
		}));
		const { setup } = await mountCurrentFlow();

		const firstStop = setup.stopFlow();
		await setup.stopFlow();
		expect(fetchAction).toHaveBeenCalledOnce();

		resolveStop({ Success: true, Message: "Flow stopped", ResponseObject: null });
		await firstStop;
	});

	it("does not refresh when the stop request itself fails", async () => {
		fetchAction.mockRejectedValue(new Error("Network unavailable"));
		const { setup } = await mountCurrentFlow();

		await setup.stopFlow();

		expect(notifyError).toHaveBeenCalledWith(expect.any(Error), "Couldn't stop timer");
		expect(refreshNuxtData).not.toHaveBeenCalled();
	});

	it("copies fetched tag ids before editing them", async () => {
		const { setup } = await mountCurrentFlow();
		setup.open = true;
		await nextTick();
		setup.currentTab = "1";
		await nextTick();

		expect(setup.chosenTagIds).toEqual(flow.value.Tags);
		expect(setup.chosenTagIds).not.toBe(flow.value.Tags);
	});

	it("does not submit a null description normalized to the empty editor value", async () => {
		flow.value = runningFlow([8, 9], null);

		await closeAdjustedFlowWithTags([8, 9]);

		expect(fetchAction).not.toHaveBeenCalled();
	});
});
