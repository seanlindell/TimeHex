import type { Ref } from "vue";
import type { Tag } from "~~/shared/types/service/Tag";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/** The timer a control acted on: the one on screen, or `null` when nothing was running. */
export type ShownTimer = Pick<CurrentFlowView, "Id" | "StartTime"> | null;

/**
 * How a refused action is checked against the timer now running: by start
 * (Stop, Split and Switch are guarded by `expectedStartTime`) or by segment id
 * (Adjust is guarded by `expectedFlowId`, and survives an in-place start edit).
 */
export type RefusalGuard = "start" | "id";

/** Reports a refused timer action; see `useTimerRefusal`. */
export type ReportRefusal = (shown: ShownTimer, title: string, serverMessage: string, guard?: RefusalGuard) => Promise<void>;

/**
 * What the header's timer controls do when the server refuses an action
 * (HTTP 200 with `Success: false`, FE-2). Each control sends the timer it was
 * showing, so the usual reason is that the timer changed in another tab or on
 * another device since the header last read it (FE-3).
 *
 * `flow` is the header's own timer data. The timer is read once, and that one
 * answer both decides what to tell the user and becomes what the header shows,
 * so the message and the screen agree. The header closes a dialog whose timer
 * that answer replaced. When the read fails, the header keeps what it had and
 * the server's own message is shown.
 */
export function useTimerRefusal(flow: Ref<CurrentFlowView | null | undefined>): ReportRefusal {
	const { notifyError } = useApi();

	return async (shown, title, serverMessage, guard = "start") => {
		let current: CurrentFlowView;
		try {
			current = await $fetch<CurrentFlowView>("/api/flow/current");
		} catch {
			notifyError(serverMessage || "Please try again.", title);
			return;
		}

		const running: ShownTimer = current.Id != null ? { Id: current.Id, StartTime: current.StartTime } : null;
		const changed = running?.Id !== shown?.Id || (guard === "start" && running?.StartTime !== shown?.StartTime);
		flow.value = current;

		notifyError(
			changed
				? "The timer changed in another tab or on another device, so nothing was done. The timer now shows what is running."
				: serverMessage || "Please try again.",
			title,
		);

		// The rest of the page (today's entries, goal progress, the catalog).
		await refreshNuxtData();
	};
}

/**
 * Drops from `selection` the tags that a successful catalog read shows were
 * deleted since the previous one (in another tab, on another device), and
 * says so. Otherwise a refused request would leave a selection the user can no
 * longer see, and every retry would send it again. A catalog that failed to
 * load (`null`/`undefined`) proves nothing, so it removes nothing.
 */
export function useDroppedTags(tags: () => Tag[] | null | undefined, selection: Ref<number[]>) {
	const { notifyError } = useApi();

	watch(tags, (next, previous) => {
		if (next == null || previous == null) return;

		const present = new Set(next.map((tag) => tag.Id));
		const deleted = previous.filter((tag) => !present.has(tag.Id));
		const dropped = deleted.filter((tag) => selection.value.includes(tag.Id));
		if (dropped.length === 0) return;

		const droppedIds = new Set(dropped.map((tag) => tag.Id));
		selection.value = selection.value.filter((id) => !droppedIds.has(id));
		notifyError(`Removed from your selection, because it no longer exists: ${dropped.map((tag) => tag.Name).join(", ")}.`, "Tags changed");
	});
}
