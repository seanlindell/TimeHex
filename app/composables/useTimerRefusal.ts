import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/** The timer a control acted on: the one on screen, or `null` when nothing was running. */
export type ShownTimer = Pick<CurrentFlowView, "Id" | "StartTime"> | null;

/**
 * What the header's timer controls do when the server refuses an action
 * (HTTP 200 with `Success: false`, FE-2). Each control sends the timer it was
 * showing (`expectedStartTime`, or `expectedFlowId` for Adjust), so the usual
 * reason is that the timer changed in another tab or on another device since
 * the header last refreshed (FE-3).
 *
 * Reads the timer once to tell that case apart, says which it was, and then
 * refreshes the page's data so the header shows what is running. Resolves to
 * whether the timer changed, so a dialog opened for the old timer can close.
 */
export function useTimerRefusal() {
	const { notifyError } = useApi();

	return async function reportRefusal(shown: ShownTimer, title: string, serverMessage: string): Promise<boolean> {
		let current: CurrentFlowView | null = null;
		try {
			current = await $fetch<CurrentFlowView>("/api/flow/current");
		} catch {
			// Unknown: report the server's answer as it stands.
		}

		const running: ShownTimer = current?.Id != null ? { Id: current.Id, StartTime: current.StartTime } : null;
		const changed = current != null && (running?.Id !== shown?.Id || running?.StartTime !== shown?.StartTime);

		notifyError(
			changed
				? "The timer changed in another tab or on another device, so nothing was done. The timer now shows what is running."
				: serverMessage || "Please try again.",
			title,
		);

		await refreshNuxtData();
		return changed;
	};
}
