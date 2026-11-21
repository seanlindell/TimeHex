/**
 * Dashboard layout saves, one at a time across every mount of the dashboard.
 * Each save is a replace-all of the layout as it is when it starts, so a save
 * queued on a dashboard the user has since left must not land after one made
 * on the dashboard they came back to, and that one must not read the layout
 * until the queue has drained. Client-only: saves start from user edits.
 */
let chain: Promise<void> = Promise.resolve();
let pending = 0;

export const dashboardSaves = {
	/** Saves queued or in flight. */
	get pending(): number {
		return pending;
	},
	enqueue(save: () => Promise<void>): void {
		pending++;
		const run = () =>
			save().finally(() => {
				pending--;
			});
		chain = chain.then(run, run);
	},
	/** Settles once every save queued so far has, whatever their outcome. */
	drained(): Promise<void> {
		return chain.catch(() => {});
	},
};
