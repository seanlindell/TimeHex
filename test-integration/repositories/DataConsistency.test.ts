import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { resolve } from "../helpers/container";
import { query } from "../helpers/database";
import { createBucket, createFlow, createGoal, createTag, createUser } from "../helpers/factories";

describe("data consistency", () => {
	it("requires an ID when legacy tag name prefixes share a code", async () => {
		const user = await createUser();
		const bucketId = await createBucket(user.id);
		const flow = await createFlow(user.id, { bucketId, startTime: Math.floor(Date.now() / 1000) - 60 });
		// 0006_add_tag_code assigned both names REA.
		await createTag(user.id, { name: "Reading", code: "REA" });
		const reader = await createTag(user.id, { name: "Reader", code: "REA" });
		const service = resolve("flowService");
		expect(await service.addTagToCurrentFlow(user.id, { code: "REA" })).toBe(false);
		expect(await resolve("tagRepository").getFlowTagsByFlowId(flow)).toEqual([]);
		expect(await service.addTagToCurrentFlow(user.id, { tagId: reader })).toBe(true);
		expect(await resolve("tagRepository").getFlowTagsByFlowId(flow)).toMatchObject([{ tag_id: reader }]);
	});

	it("SQL-4: an incomplete legacy goal without a period is absent from the active list", async () => {
		const user = await createUser();
		const bucket = await createBucket(user.id);
		const active = await createGoal(user.id, { bucketIds: [bucket] });
		await resolve("goalRepository").createGoal({
			user_id: user.id, name: "Interrupted create", color: "#123456", code: "LEG", favorite: false, weight: "1",
		});

		const goals = resolve("goalService");
		expect((await goals.getActiveGoalsWithRelations(user.id)).map((goal) => goal.id)).toEqual([active]);
		expect((await goals.getActiveGoals(user.id)).map((goal) => goal.Id)).toEqual([active]);
	});

	it("SQL-6: out-of-order violation writes preserve the first and latest event data", async () => {
		const user = await createUser();
		const windowStart = 1_800_000_000_000;
		const first = windowStart + 100;
		const latest = windowStart + 200;
		const key = user.email;
		const violations = resolve("rateLimitViolationRepository");
		const common = { action: "loginEmail", key, key_type: "email", window_start: windowStart } as const;

		await violations.recordViolation({ ...common, first_seen_at: latest, occurred_at: latest, source_ip: "192.0.2.2" });
		await violations.recordViolation({ ...common, first_seen_at: first, occurred_at: first, source_ip: "192.0.2.1" });

		const rows = await query(sql`
			SELECT attempts, first_seen_at::text, occurred_at::text, source_ip
			FROM rate_limit_violations WHERE action = ${common.action} AND key = ${key}
		`);
		expect(rows).toEqual([
			{ attempts: 2, first_seen_at: String(first), occurred_at: String(latest), source_ip: "192.0.2.2" },
		]);
	});
});
