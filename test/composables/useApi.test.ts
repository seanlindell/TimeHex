import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

// The app's `useApi` is LS Layerbase's, plus its own `run(action)`. The layer's
// half (messages, `watchFetchError`, the notify hook) is tested in the layer;
// this pins the app's `run` and that the rest is passed through.

const layerApi = {
	notifyError: vi.fn(),
	notifySuccess: vi.fn(),
	watchFetchError: vi.fn(),
	run: vi.fn(),
};

vi.mock("ls-layerbase/app/composables/useApi", () => ({ useApi: () => layerApi }));

const { useApi } = await import("~/composables/useApi");

describe("useApi", () => {
	it("returns the action's result and clears the pending flag", async () => {
		const pending = ref(false);
		const { run } = useApi();

		const result = run(async () => {
			expect(pending.value).toBe(true);
			return 42;
		}, { pending });

		expect(await result).toBe(42);
		expect(pending.value).toBe(false);
		expect(layerApi.notifyError).not.toHaveBeenCalled();
	});

	it("turns a thrown error into the layer's error notification and resolves undefined", async () => {
		const pending = ref(false);
		const error = new Error("boom");
		const { run } = useApi();

		expect(await run(() => Promise.reject(error), { pending, errorTitle: "Couldn't load" })).toBeUndefined();
		expect(layerApi.notifyError).toHaveBeenCalledWith(error, "Couldn't load");
		expect(pending.value).toBe(false);
	});

	it("keeps the layer's helpers, and replaces only `run`", () => {
		const api = useApi();

		expect(api.watchFetchError).toBe(layerApi.watchFetchError);
		expect(api.notifyError).toBe(layerApi.notifyError);
		expect(api.run).not.toBe(layerApi.run);
	});
});
