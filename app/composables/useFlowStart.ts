import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

/**
 * Starts (or switches) the timer into a bucket with one call and no tags —
 * the quick-switch row and the command palette both do exactly this. The
 * server banks a running timer as an entry first (`flow/new`), so a switch
 * is a new block, not an edit of the old one.
 */
export function useFlowStart() {
	const { run } = useApi();
	const pending = ref(false);

	async function startBucket(bucketId: number): Promise<boolean> {
		if (pending.value) return false;

		const result = await run(() => $fetch<IActionResult<null>>("/api/flow/new", {
			method: "POST",
			body: { timeBucketId: bucketId, description: "", newTags: [] },
		}), { pending, errorTitle: "Couldn't start timer" });

		if (result == null) return false;

		// Every instrument on the page reads the timer or today's totals.
		await refreshNuxtData();
		return result.Success;
	}

	return { startBucket, pending };
}
