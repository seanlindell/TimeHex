import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, nextTick, ref, watch, type Ref } from "vue";
import type { ClockFormat } from "~~/shared/utils/clockFormat";
import type { SettingsView } from "~~/shared/types/view/SettingsView";

const states = new Map<string, Ref<unknown>>();
const data = ref<SettingsView | null>(null);
const user = ref<{ id: number } | null>({ id: 7 });
const loggedIn = ref(true);
const nuxtApp = {};
vi.stubGlobal("computed", computed);
vi.stubGlobal("watch", watch);
vi.stubGlobal("useNuxtApp", () => nuxtApp);
vi.stubGlobal("clearNuxtData", vi.fn());
vi.stubGlobal("useState", (key: string, init: () => unknown) => {
	if (!states.has(key)) states.set(key, ref(init()));
	return states.get(key);
});
vi.stubGlobal("useUserSession", () => ({ loggedIn, user }));
vi.stubGlobal("useFetch", () => ({ data, refresh: vi.fn() }));

const { useAccountSettings } = await import("~/composables/useAccountSettings");
vi.stubGlobal("useAccountSettings", useAccountSettings);
const { useClockFormat } = await import("~/composables/useClockFormat");

const settings = (ClockFormat: ClockFormat) => ({ ClockFormat }) as SettingsView;

describe("useClockFormat", () => {
	beforeEach(() => {
		states.clear();
		data.value = null;
		user.value = { id: 7 };
	});

	it("uses the place's own clock under Automatic and before the settings load", () => {
		const { chosen, hourCycle } = useClockFormat();
		expect([hourCycle("h12"), hourCycle("h23")]).toEqual(["h12", "h23"]);
		data.value = settings("automatic");
		expect([hourCycle("h12"), hourCycle("h23")]).toEqual(["h12", "h23"]);
		expect(chosen.value).toBeUndefined();
	});

	it("uses the chosen clock everywhere, and follows a change", () => {
		data.value = settings("24_hour");
		const { hourCycle, localClock } = useClockFormat();
		expect([hourCycle("h12"), hourCycle("h23"), localClock()]).toEqual(["h23", "h23", "h23"]);
		data.value = settings("12_hour");
		expect([hourCycle("h12"), hourCycle("h23"), localClock()]).toEqual(["h12", "h12", "h12"]);
	});

	// Nuxt clears a fetch's data when a read fails, and the layout polls.
	it("keeps the last known clock when a later read fails, but not for another account", async () => {
		data.value = settings("24_hour");
		const { chosen } = useClockFormat();
		data.value = null;
		await nextTick();
		expect(chosen.value).toBe("h23");
		expect(useAccountSettings().data.value).toBeNull();

		user.value = { id: 8 };
		expect(chosen.value).toBeUndefined();
	});
});
