import { ref, watch, type Ref } from "vue";
import { useApi } from "~/composables/useApi";
import type { Tag } from "~~/shared/types/service/Tag";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/** The timer a control acted on: the one on screen, or `null` when nothing was running. */
export type ShownTimer = Pick<CurrentFlowView, "Id" | "StartTime"> | null;

/**
 * How a refused action is checked against the timer now running: by start
 * (Split is guarded by `expectedStartTime`), by segment id (Adjust is guarded
 * by `expectedFlowId`, and survives an in-place start edit), or not at all
 * (`none`: Start, Switch and Stop act on whatever is running when they arrive,
 * so their refusals are never about a changed timer).
 */
export type RefusalGuard = "start" | "id" | "none";

/** Reports a refused timer action; see `useTimerRefusal`. */
export type ReportRefusal = (shown: ShownTimer, title: string, serverMessage: string, guard?: RefusalGuard) => Promise<void>;

/**
 * What the header's timer controls do when the server refuses an action
 * (HTTP 200 with `Success: false`, FE-2). Split and Adjust send the timer they
 * were opened for, because their choices were made for it, so the usual reason
 * is that the timer changed in another tab or on another device since (FE-3).
 * Start, Switch and Stop act on whatever is running, as a deliberate choice:
 * switching or stopping a timer that changed elsewhere ends it now, which is
 * what the user asked for whichever timer it is.
 *
 * `timer` is the header's timer (`useTimerReads`). The timer is read once,
 * and that answer both decides what to tell the user and, unless a newer read
 * has landed meanwhile, becomes what the header shows, so the message and the
 * screen agree. The header closes a dialog whose timer a successful answer
 * replaced. When the read fails, the header keeps what it had and the
 * server's own message is shown.
 */
export function useTimerRefusal(timer: TimerReads): ReportRefusal {
	const { notifyError } = useApi();

	return async (shown, title, serverMessage, guard = "start") => {
		const read = timer.begin();
		let current: CurrentFlowView;
		try {
			current = await $fetch<CurrentFlowView>("/api/flow/current");
		} catch {
			notifyError(serverMessage || "Please try again.", title);
			return;
		}

		const running: ShownTimer = current.Id != null ? { Id: current.Id, StartTime: current.StartTime } : null;
		const changed = guard !== "none" && (running?.Id !== shown?.Id || (guard === "start" && running?.StartTime !== shown?.StartTime));
		timer.adopt(current, read);

		notifyError(
			changed
				? "The timer changed in another tab or on another device, so nothing was done. The timer now shows what is running."
				: serverMessage || "Please try again.",
			title,
		);

		// The rest of the page (today's entries, goal progress, the catalog). The
		// header's own read in it is sequenced too: a failure leaves the header
		// as it is, and a success is a newer answer than the one above. Not
		// waited for: the caller holds its control until this returns, and a
		// retry made while the page catches up would be ignored.
		void refreshNuxtData();
	};
}

/** The header's timer, taken from successful reads only, newest read first. */
export interface TimerReads {
	/** The timer the header shows; `null` until one has been read. */
	shown: Ref<CurrentFlowView | null>;
	/** Numbers a read as it starts; pass the number to `adopt` with its answer. */
	begin(): number;
	/** Shows `view`, unless a read started later has already been shown. */
	adopt(view: CurrentFlowView, read: number): void;
	/**
	 * Clears `shown` and invalidates every read started so far without resetting
	 * the counter to zero, so a slow response from a signed-out account can
	 * never be adopted after another account signs in.
	 */
	reset(): void;
}

/**
 * Orders the header's timer reads (its `useFetch`, the 30-second refresh, a
 * page refresh, and a refusal's own read) by when they started. An answer
 * that arrives after a newer one is dropped, so a slow read can't put back a
 * timer that has since been replaced, or close a dialog opened for the new
 * one. A failed read changes nothing, where Nuxt's data would reset to empty
 * and make a running timer look stopped.
 */
export function useTimerReads(): TimerReads {
	const shown = ref<CurrentFlowView | null>(null);
	let started = 0;
	let adopted = -1;

	return {
		shown,
		begin: () => ++started,
		adopt(view, read) {
			if (read < adopted) return;
			adopted = read;
			shown.value = view;
		},
		reset() {
			adopted = ++started;
			shown.value = null;
		},
	};
}

/** A successful tag catalog read, with the `performance.now()` its request started at. */
export interface TagCatalogRead {
	tags: Tag[];
	requestedAt: number;
}

/**
 * Keeps `selection` (and `baseline`, the selection a dialog opened with) to
 * tags that exist. Every successful catalog read is checked, so a tag deleted
 * in another tab or on another device leaves the selection, with a notice,
 * even when the read before it failed. Otherwise a refused request would leave
 * a selection the user can no longer see, and every retry would send it
 * again. A catalog that failed to load (`null`/`undefined`) proves nothing, so
 * it removes nothing. Tags are deleted outright (`TagService.deleteTag`), so a
 * tag missing from a successful catalog is gone. Only while the dialog is
 * `open`: a closed one keeps its last selection until it reopens and seeds a
 * new one, and deleting a tag elsewhere in the app must not say anything about
 * it. Names are still recorded while closed.
 *
 * Only a list requested after the dialog opened can prune: the selection was
 * seeded then, from a timer read that may be newer than an older list still
 * on its way, which would lack a tag created and attached elsewhere meanwhile.
 * A refused request refreshes the list, which is how a deleted tag is found.
 */
export function useDroppedTags(catalog: () => TagCatalogRead | null | undefined, open: Ref<boolean>, selection: Ref<number[]>, baseline?: Ref<number[]>) {
	const { notifyError } = useApi();
	// The last names seen, to say which tags went.
	const names = new Map<number, string>();
	// `performance.now()` when the dialog last opened.
	let openedAt = Number.POSITIVE_INFINITY;
	watch(open, (isOpen) => { if (isOpen) openedAt = performance.now(); }, { immediate: true });

	watch(catalog, (read) => {
		if (read == null) return;
		const next = read.tags;
		if (!open.value || read.requestedAt <= openedAt) {
			for (const tag of next) names.set(tag.Id, tag.Name);
			return;
		}

		const present = new Set(next.map((tag) => tag.Id));
		const dropped = selection.value.filter((id) => !present.has(id));
		if (baseline != null) baseline.value = baseline.value.filter((id) => present.has(id));
		const droppedNames = dropped.map((id) => names.get(id) ?? "a deleted tag");
		for (const tag of next) names.set(tag.Id, tag.Name);
		if (dropped.length === 0) return;

		selection.value = selection.value.filter((id) => present.has(id));
		notifyError(`Removed from your selection, because it no longer exists: ${droppedNames.join(", ")}.`, "Tags changed");
	}, { immediate: true });
}
