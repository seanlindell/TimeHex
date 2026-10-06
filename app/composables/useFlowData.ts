import type { Bucket } from "~~/shared/types/service/Bucket";
import type { Tag } from "~~/shared/types/service/Tag";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

/**
 * The running timer, the buckets it can run in and the tags it can carry.
 *
 * Keyed so the home grid, the running tile and the start sheet all read one
 * request each rather than three, and so `refreshNuxtData` after a change
 * refreshes every reader at once. The three ways to change a running timer are
 * different operations on the server, which is why they stay separate here:
 *
 * - `start` (`flow/new`) banks the running timer as an entry, if there is one,
 *   and starts fresh in the chosen bucket — tapping a tile.
 * - `stop` (`flow/stop`) banks it and leaves nothing running.
 * - Adjust (`flow/replace`) and Split (`flow/split`) live in their own dialogs.
 */
export function useFlowData(options: { reportErrors?: boolean } = {}) {
	const { run, watchFetchError } = useApi();

	const { data: flow, refresh: refreshFlow, error: flowError } = useFetch<CurrentFlowView>("/api/flow/current", { key: "flow-current" });
	const { data: bucketData, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all", { key: "buckets-all" });
	const { data: tagData, error: tagsError } = useFetch<Tag[]>("/api/tag/all", { key: "tags-all" });

	// Several components read this at once (the tiles, the tab bar, the sheet),
	// and each would toast the same failure. The layout's timer sheet is always
	// mounted, so it alone reports.
	if (options.reportErrors) {
		watchFetchError(flowError, "Couldn't load current timer");
		watchFetchError(bucketsError, "Couldn't load buckets");
		watchFetchError(tagsError, "Couldn't load tags");
	}

	const buckets = computed<Bucket[]>(() => bucketData.value ?? []);
	const tags = computed<Tag[]>(() => tagData.value ?? []);

	const isRunning = computed(() => flow.value?.Id != null);

	/** The tags on the running timer, resolved to their rows. */
	const flowTags = computed<Tag[]>(() => {
		const ids = flow.value?.Tags ?? [];
		return ids
			.map((id) => tags.value.find((tag) => tag.Id === id))
			.filter((tag): tag is Tag => tag != null);
	});

	/** Every page's data can depend on the timer (today's entries, goal progress), so refresh it all. */
	async function refreshAll() {
		await refreshNuxtData();
	}

	async function start(bucketId: number, options: { description?: string; tagIds?: number[]; pending?: Ref<boolean> } = {}) {
		const result = await run(() => $fetch<IActionResult<null>>("/api/flow/new", {
			method: "POST",
			body: {
				timeBucketId: bucketId,
				description: options.description ?? "",
				newTags: options.tagIds ?? [],
			},
		}), { pending: options.pending, errorTitle: "Couldn't start timer" });

		if (result == null) return false;

		await refreshAll();
		return true;
	}

	async function stop(pending?: Ref<boolean>) {
		const result = await run(() => $fetch<IActionResult<null>>("/api/flow/stop", {
			method: "POST",
		}), { pending, errorTitle: "Couldn't stop timer" });

		if (result == null) return false;

		await refreshAll();
		return true;
	}

	return { flow, buckets, tags, flowTags, isRunning, refreshFlow, refreshAll, start, stop };
}
