import { useTimestamp } from "@vueuse/core";
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

/**
 * The running timer, shared by the dock and the Insights widget.
 *
 * The fetches are keyed, so every caller on a page reuses one request each for
 * the timer, the buckets and the tags; `dedupe: "defer"` makes a second caller
 * await the first request rather than cancel it.
 */
export function useCurrentFlow() {
	const { run, watchFetchError } = useApi();

	const flowRequest = useFetch<CurrentFlowView>("/api/flow/current", { key: "current-flow", dedupe: "defer" });
	const { data: flow, refresh, error: flowError } = flowRequest;
	watchFetchError(flowError, "Couldn't load current timer");

	const { data: buckets, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all", { key: "current-flow-buckets", dedupe: "defer" });
	watchFetchError(bucketsError, "Couldn't load buckets");
	const { data: tags, error: tagsError } = useFetch<Tag[]>("/api/tag/all", { key: "current-flow-tags", dedupe: "defer" });
	watchFetchError(tagsError, "Couldn't load tags");

	// The readout only shows whole seconds, so tick once a second rather than on
	// every animation frame (VueUse's default).
	const timeStamp = useTimestamp({ interval: 1000 });

	const pending = ref(false);

	const isRunning = computed(() => flow.value?.Id != null);

	const flowTags = computed(() => {
		const ids = flow.value?.Tags ?? [];
		const all = tags.value ?? [];
		return ids
			.map((id) => all.find((tag) => tag.Id === id))
			.filter((tag): tag is Tag => tag != null);
	});

	const displayTime = computed(() => {
		if (!flow.value || flow.value.StartTime == null) return "";

		return formatFlowDuration(timeStamp.value, flow.value.StartTime);
	});

	/** What the timer is for: its description, or the bucket's name when it has none. */
	const title = computed(() => {
		if (flow.value == null) return "";

		return flow.value.Description || flow.value.TimeBucketName || "";
	});

	/** Every page's data can depend on the timer (today's entries, goal progress), so refresh it all. */
	async function refreshAll() {
		await refreshNuxtData();
	}

	async function stopFlow() {
		if (pending.value) return;

		const result = await run(() => $fetch<IActionResult<null>>("/api/flow/stop", {
			method: "POST",
		}), { pending, errorTitle: "Couldn't stop timer" });

		if (result == null) return;

		await refreshAll();
	}

	return {
		/** Awaitable, for a component that wants the SSR payload before its first paint. */
		flowRequest,
		flow,
		refresh,
		buckets,
		tags,
		isRunning,
		flowTags,
		displayTime,
		title,
		pending,
		stopFlow,
		refreshAll,
	};
}
