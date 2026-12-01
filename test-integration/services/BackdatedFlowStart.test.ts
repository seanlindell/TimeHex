import { describe, it, expect } from "vitest";
import { sql } from "drizzle-orm";
import { query } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createBucket, createFlow, createUser } from "../helpers/factories";

/**
 * Bug hunt 2026-11-30 (TST-6): `POST /api/flow/new` takes an optional
 * `startTime` ("defaults to now ... not more than 31 days ago") and, when a
 * timer is running, banks it as an entry first. `FlowService.newFlowLocked`
 * banks the running timer up to *now* but starts the new one at the
 * requested `startTime`, so a backdated switch counts the stretch between
 * the two twice — once in the banked entry, once in the new timer — and both
 * goals' totals include it. (The web app's quick entry switches through
 * `flow/split`, which does not have this problem; API clients can hit it.)
 *
 * Expected: the time is counted once — either the running timer is banked
 * up to the new start, or a start before now is refused while a timer runs.
 * Fails on the base commit.
 */
describe("starting a backdated timer while one runs (TST-6)", () => {
	const flowService = resolve("flowService");

	it("does not count the stretch between the new start and now twice", async () => {
		const user = await createUser();
		const first = await createBucket(user.id);
		const second = await createBucket(user.id);
		const now = Math.floor(Date.now() / 1000);
		await createFlow(user.id, { bucketId: first, startTime: now - 3600 });

		const started = await flowService.newFlow(user.id, { timeBucketId: second, startTime: now - 1800 });

		if (!started) return; // Refusing the backdated start is a valid fix.
		const [banked] = await query<{ end_time: number }>(sql`SELECT end_time FROM time_entries WHERE user_id = ${user.id}`);
		const [running] = await query<{ start_time: number }>(sql`SELECT start_time FROM time_flows WHERE user_id = ${user.id}`);
		expect(Number(banked!.end_time)).toBeLessThanOrEqual(Number(running!.start_time));
	});
});
