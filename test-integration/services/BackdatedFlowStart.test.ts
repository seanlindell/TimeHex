import { describe, it, expect } from "vitest";
import { sql } from "drizzle-orm";
import { query } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createBucket, createFlow, createUser } from "../helpers/factories";

describe("starting a backdated timer while one runs (TST-6)", () => {
	const flowService = resolve("flowService");

	it("does not count the stretch between the new start and now twice", async () => {
		const user = await createUser();
		const first = await createBucket(user.id);
		const second = await createBucket(user.id);
		const now = Math.floor(Date.now() / 1000);
		await createFlow(user.id, { bucketId: first, startTime: now - 3600 });

		const started = await flowService.newFlow(user.id, { timeBucketId: second, startTime: now - 1800 });

		expect(started).toBe(true);
		const [banked] = await query<{ end_time: number }>(sql`SELECT end_time FROM time_entries WHERE user_id = ${user.id}`);
		const [running] = await query<{ start_time: number }>(sql`SELECT start_time FROM time_flows WHERE user_id = ${user.id}`);
		expect(Number(banked!.end_time)).toBe(now - 1800);
		expect(Number(running!.start_time)).toBe(now - 1800);
	});

	it.each([0, -1])("refuses an explicit cutover %i seconds from the running start", async (offset) => {
		const user = await createUser();
		const first = await createBucket(user.id);
		const second = await createBucket(user.id);
		const startTime = Math.floor(Date.now() / 1000) - 3600;
		await createFlow(user.id, { bucketId: first, startTime });

		expect(await flowService.newFlow(user.id, { timeBucketId: second, startTime: startTime + offset })).toBe(false);
		expect(await flowService.getCurrentFlow(user.id)).toMatchObject({ TimeBucketId: first, StartTime: startTime });
		expect(await query(sql`SELECT id FROM time_entries WHERE user_id = ${user.id}`)).toEqual([]);
	});

	it("allows an ordinary switch to clear a legacy future-started timer", async () => {
		const user = await createUser();
		const first = await createBucket(user.id);
		const second = await createBucket(user.id);
		await createFlow(user.id, { bucketId: first, startTime: Math.floor(Date.now() / 1000) + 600 });

		expect(await flowService.newFlow(user.id, { timeBucketId: second })).toBe(true);
		expect(await flowService.getCurrentFlow(user.id)).toMatchObject({ TimeBucketId: second });
		expect(await query(sql`SELECT id FROM time_entries WHERE user_id = ${user.id}`)).toEqual([]);
	});
});
