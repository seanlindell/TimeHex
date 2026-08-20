/**
 * The one spec in the suite that needs a real PostgreSQL server.
 *
 * Every other service test mocks the repositories away, which is exactly why
 * the bug in issue #158 survived them: `newFlow` read "nothing running" and
 * then inserted, and with the repositories mocked there is no second
 * connection for those two steps to interleave with. Twelve simultaneous
 * `POST /api/flow/new` calls against the real thing once left five running
 * flows for one account. Reproducing that needs concurrent transactions on
 * separate connections, so it needs a database.
 *
 * Set `TEST_DATABASE_URL` to an empty, disposable database to run it — the
 * suite migrates whatever it is pointed at and writes rows. CI provisions one;
 * locally, `createdb timehex_agent_<slug>` and pass it in. Without the
 * variable these tests skip rather than fail, so `pnpm test` still works with
 * no database around.
 *
 * The last block covers the other half of the fix: the migration that has to
 * collapse the duplicates the old race already left behind before the index
 * can exist.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Repositories reach the database through `shared/db`, which reads
// DATABASE_URL when the module first evaluates. Point it at the throwaway
// database before anything imports it — and never at whatever `.env` names.
if (TEST_DATABASE_URL != null) {
	process.env.DATABASE_URL = TEST_DATABASE_URL;
}

const describeWithDatabase = TEST_DATABASE_URL != null ? describe : describe.skip;

describeWithDatabase("FlowService against PostgreSQL", () => {
	// Typed through the imports themselves; `await import` keeps the module
	// graph from evaluating (and connecting) when the suite is skipped.
	type Db = Awaited<typeof import("~~/shared/db")>["db"];
	type FlowServiceType = InstanceType<Awaited<typeof import("~~/app/utils/server/services/FlowService")>["FlowService"]>;

	let db: Db;
	let service: FlowServiceType;
	let userId: number;
	let workBucketId: number;
	let restBucketId: number;

	beforeAll(async () => {
		const { runMigrations } = await import("~~/shared/db/migrate");
		await runMigrations();

		const dbModule = await import("~~/shared/db");
		db = dbModule.db;

		const { FlowService } = await import("~~/app/utils/server/services/FlowService");
		const { FlowRepository } = await import("~~/app/utils/server/repositories/FlowRepository");
		const { BucketRepository } = await import("~~/app/utils/server/repositories/BucketRepository");
		const { EntryRepository } = await import("~~/app/utils/server/repositories/EntryRepository");
		const { TagRepository } = await import("~~/app/utils/server/repositories/TagRepository");
		const { TransactionManager } = await import("~~/app/utils/server/TransactionManager");

		service = new FlowService({
			flowRepository: new FlowRepository(),
			bucketRepository: new BucketRepository(),
			entryRepository: new EntryRepository(),
			tagRepository: new TagRepository(),
			transactionManager: new TransactionManager(),
		});

		const { users, timeBuckets } = await import("~~/shared/db/schema");

		// A fresh account per run, so a re-run against a kept database — or two
		// worktrees pointed at the same one — cannot see each other's flows.
		const [user] = await db
			.insert(users)
			.values({ username: "flow-concurrency", email: `flow-concurrency+${process.pid}-${Date.now()}@example.test` })
			.returning({ id: users.id });
		userId = user!.id;

		const buckets = await db
			.insert(timeBuckets)
			.values([
				{ name: "Work", code: "W", color: "#ff0000", user_id: userId },
				{ name: "Rest", code: "R", color: "#00ff00", user_id: userId },
			])
			.returning({ id: timeBuckets.id });
		workBucketId = buckets[0]!.id;
		restBucketId = buckets[1]!.id;
	}, 60_000);

	afterAll(async () => {
		if (db == null) return;

		const { eq } = await import("drizzle-orm");
		const { users, timeBuckets, timeFlows, timeEntries } = await import("~~/shared/db/schema");

		// Children before parents; this account owns no tags, so flow_tags and
		// entry_tags are empty for it.
		await db.delete(timeFlows).where(eq(timeFlows.user_id, userId));
		await db.delete(timeEntries).where(eq(timeEntries.user_id, userId));
		await db.delete(timeBuckets).where(eq(timeBuckets.user_id, userId));
		await db.delete(users).where(eq(users.id, userId));

		// Without this the pool keeps the process alive after the run.
		await db.$client.end();
	});

	/** Every flow row this account has, which the invariant says is at most one. */
	async function runningFlows() {
		const { eq } = await import("drizzle-orm");
		const { timeFlows } = await import("~~/shared/db/schema");
		return await db.select().from(timeFlows).where(eq(timeFlows.user_id, userId));
	}

	/** Entries whose end is not strictly after their start — always a bug. */
	async function nonPositiveEntries() {
		const { and, eq, sql } = await import("drizzle-orm");
		const { timeEntries } = await import("~~/shared/db/schema");
		return await db
			.select()
			.from(timeEntries)
			.where(and(
				eq(timeEntries.user_id, userId),
				sql`${timeEntries.end_time} <= ${timeEntries.start_time}`,
			));
	}

	async function reset() {
		const { eq } = await import("drizzle-orm");
		const { timeFlows, timeEntries } = await import("~~/shared/db/schema");
		await db.delete(timeFlows).where(eq(timeFlows.user_id, userId));
		await db.delete(timeEntries).where(eq(timeEntries.user_id, userId));
	}

	it("leaves one running flow when twelve starts arrive at once", async () => {
		// The reported reproduction: twelve concurrent POST /api/flow/new, which
		// used to report success twelve times and leave five rows behind.
		// Repeated, because the window it used to lose in is a few milliseconds
		// wide and one burst can miss it by luck.
		for (let round = 0; round < 10; round++) {
			await reset();

			const outcomes = await Promise.all(
				Array.from({ length: 12 }, () => service.newFlow(userId, { timeBucketId: workBucketId })),
			);

			expect(outcomes.every((outcome) => outcome === "success" || outcome === "conflict")).toBe(true);
			expect(await runningFlows()).toHaveLength(1);
			expect(await nonPositiveEntries()).toHaveLength(0);
		}
	}, 30_000);

	it("leaves at most one running flow under mixed starts, replaces, splits and stops", async () => {
		await reset();

		const transitions = Array.from({ length: 24 }, (_unused, index) => {
			switch (index % 4) {
				case 0: return () => service.newFlow(userId, { timeBucketId: workBucketId });
				case 1: return () => service.replaceFlow(userId, { timeBucketId: restBucketId });
				case 2: return () => service.splitFlow(userId, { splitTimeAgo: 0 });
				default: return () => service.stopFlow(userId);
			}
		});

		const outcomes = await Promise.all(transitions.map((transition) => transition()));

		// Nothing throws and nothing is left undecided: every caller gets one of
		// the three defined outcomes rather than a 500.
		expect(outcomes.every((outcome) => ["success", "rejected", "conflict"].includes(outcome))).toBe(true);
		expect((await runningFlows()).length).toBeLessThanOrEqual(1);
		expect(await nonPositiveEntries()).toHaveLength(0);
	}, 30_000);

	it("refuses a second flow row for the same user at the database level", async () => {
		await reset();

		// The invariant without the service in front of it: even a writer that
		// skips the lock cannot produce two running flows.
		const { FlowRepository } = await import("~~/app/utils/server/repositories/FlowRepository");
		const repository = new FlowRepository();
		const flow = { user_id: userId, time_bucket_id: workBucketId, description: "", start_time: 1_000 };

		expect(await repository.createFlow(flow)).not.toBeNull();
		expect(await repository.createFlow({ ...flow, start_time: 2_000 })).toBeNull();
		expect(await runningFlows()).toHaveLength(1);
	}, 30_000);

	it("serializes transitions so a concurrent stop cannot bank the same flow twice", async () => {
		await reset();

		const startTime = Math.floor(Date.now() / 1000) - 600;
		expect(await service.newFlow(userId, { timeBucketId: workBucketId, startTime })).toBe("success");

		const outcomes = await Promise.all(Array.from({ length: 8 }, () => service.stopFlow(userId)));

		// Exactly one stop finds something to stop; the rest are told there was
		// nothing running, deterministically, instead of duplicating the entry.
		expect(outcomes.filter((outcome) => outcome === "success")).toHaveLength(1);
		expect(await runningFlows()).toHaveLength(0);

		const { eq } = await import("drizzle-orm");
		const { timeEntries } = await import("~~/shared/db/schema");
		const entries = await db.select().from(timeEntries).where(eq(timeEntries.user_id, userId));
		expect(entries).toHaveLength(1);
		expect(entries[0]!.start_time).toBe(startTime);
	}, 30_000);

	/**
	 * The migration has to run on databases the old race already damaged, and
	 * those are exactly the ones where a bare `CREATE UNIQUE INDEX` would fail
	 * and take the deploy down on boot. Recreating that state means dropping
	 * the index and inserting the duplicates the constraint now forbids, then
	 * replaying the migration file itself — the same statements
	 * `server/plugins/00.migrate.ts` applies.
	 */
	describe("the 0013 migration, on a database that already has duplicates", () => {
		it("keeps the newest flow, banks the rest as entries, and creates the index", async () => {
			await reset();

			const { readFile } = await import("node:fs/promises");
			const { and, eq, sql } = await import("drizzle-orm");
			const { timeFlows, timeEntries, tags, flowTags, entryTags, timeGoals, dayRecords, dayRecordGoalInstances } =
				await import("~~/shared/db/schema");

			await db.execute(sql`drop index "time_flows_user_id_unique"`);

			const [tag] = await db
				.insert(tags)
				.values({ name: "Deep", code: "DEE", color: "#0000ff", user_id: userId })
				.returning({ id: tags.id });

			// Three running flows for one account: two stale, one current.
			// A cached percentage for a day the banked entries will land on.
			// `DayRecordService.resolveDayRecord` serves a past day's cached row
			// whenever it is non-null, so leaving these behind would keep
			// reporting numbers computed before the migration added that time.
			const [goal] = await db
				.insert(timeGoals)
				.values({ name: "Focus", code: "F", color: "#123456", user_id: userId, favorite: false })
				.returning({ id: timeGoals.id });
			const [cachedDay] = await db
				.insert(dayRecords)
				.values({ user_id: userId, date: "1970-01-01", cached_percentage: "0", last_updated: "1970-01-01" })
				.returning({ id: dayRecords.id });
			await db.insert(dayRecordGoalInstances).values({
				day_record_id: cachedDay!.id,
				time_goal_id: goal!.id,
				last_updated: "1970-01-01",
				duration: 0,
			});

			const duplicates = await db
				.insert(timeFlows)
				.values([
					{ user_id: userId, time_bucket_id: workBucketId, description: "oldest", start_time: 1_000 },
					{ user_id: userId, time_bucket_id: restBucketId, description: "newest", start_time: 3_000 },
					{ user_id: userId, time_bucket_id: workBucketId, description: "middle", start_time: 2_000 },
				])
				.returning({ id: timeFlows.id, description: timeFlows.description });
			const oldest = duplicates.find((flow) => flow.description === "oldest")!;
			await db.insert(flowTags).values({ flow_id: oldest.id, tag_id: tag!.id });

			const migration = await readFile("drizzle/0013_one_flow_per_user.sql", "utf8");
			for (const statement of migration.split("--> statement-breakpoint")) {
				await db.execute(sql.raw(statement));
			}

			// The most recently started flow survives; nothing else is running.
			const survivors = await runningFlows();
			expect(survivors).toHaveLength(1);
			expect(survivors[0]!.description).toBe("newest");

			// The two it displaced kept their tracked time, each ending where
			// the survivor begins.
			const banked = await db
				.select()
				.from(timeEntries)
				.where(eq(timeEntries.user_id, userId))
				.orderBy(timeEntries.start_time);
			expect(banked.map((entry) => [entry.start_time, entry.end_time])).toEqual([[1_000, 3_000], [2_000, 3_000]]);
			expect(await nonPositiveEntries()).toHaveLength(0);

			// And their tags came with them.
			const movedTags = await db
				.select()
				.from(entryTags)
				.where(and(eq(entryTags.entry_id, banked[0]!.id), eq(entryTags.tag_id, tag!.id)));
			expect(movedTags).toHaveLength(1);
			expect(await db.select().from(flowTags).where(eq(flowTags.flow_id, oldest.id))).toHaveLength(0);

			// The derived day-record cache for this account is gone, so the days
			// the banked entries fall on are recomputed on the next read rather
			// than served from a percentage that predates them.
			expect(await db.select().from(dayRecords).where(eq(dayRecords.user_id, userId))).toHaveLength(0);
			expect(await db.select().from(dayRecordGoalInstances).where(eq(dayRecordGoalInstances.time_goal_id, goal!.id)))
				.toHaveLength(0);

			// The index the migration exists to create is back in place.
			const { FlowRepository } = await import("~~/app/utils/server/repositories/FlowRepository");
			expect(await new FlowRepository().createFlow({
				user_id: userId,
				time_bucket_id: workBucketId,
				description: "",
				start_time: 4_000,
			})).toBeNull();

			await db.delete(entryTags).where(eq(entryTags.entry_id, banked[0]!.id));
			await db.delete(tags).where(eq(tags.user_id, userId));
			await db.delete(timeGoals).where(eq(timeGoals.user_id, userId));
		}, 30_000);
	});
});
