import { describe, expect, it } from "vitest";
import { dashboardSaves } from "../../app/utils/dashboardSaves";

/** A save that runs only when released, recording that it ran. */
function heldSave(log: string[], name: string) {
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	return {
		save: async () => {
			log.push(`${name} started`);
			await gate;
			log.push(`${name} done`);
		},
		release: () => release(),
	};
}

describe("dashboardSaves", () => {
	it("runs saves one at a time, in the order they were queued", async () => {
		const log: string[] = [];
		const first = heldSave(log, "first");
		const second = heldSave(log, "second");
		dashboardSaves.enqueue(first.save);
		dashboardSaves.enqueue(second.save);
		await Promise.resolve();
		expect(log).toEqual(["first started"]);
		expect(dashboardSaves.pending).toBe(2);

		second.release();
		first.release();
		await dashboardSaves.drained();
		expect(log).toEqual(["first started", "first done", "second started", "second done"]);
		expect(dashboardSaves.pending).toBe(0);
	});

	it("skips a queued save that is no longer wanted when its turn comes", async () => {
		const log: string[] = [];
		const first = heldSave(log, "first");
		let signedIn = 7;
		dashboardSaves.enqueue(first.save);
		// Queued by account 7; another account signs in before it runs.
		const account = signedIn;
		dashboardSaves.enqueue(
			async () => {
				log.push("stale save");
			},
			() => signedIn === account,
		);
		signedIn = 8;
		first.release();
		await dashboardSaves.drained();
		expect(log).toEqual(["first started", "first done"]);
		expect(dashboardSaves.pending).toBe(0);
	});

	it("keeps going after a save that throws, and drained() still settles", async () => {
		const log: string[] = [];
		dashboardSaves.enqueue(async () => {
			throw new Error("network");
		});
		dashboardSaves.enqueue(async () => {
			log.push("after the failure");
		});
		await dashboardSaves.drained();
		expect(log).toEqual(["after the failure"]);
		expect(dashboardSaves.pending).toBe(0);
	});
});
