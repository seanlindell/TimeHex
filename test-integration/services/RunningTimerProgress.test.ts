import { describe, it, expect, afterEach, vi } from "vitest";
import { DateTime } from "luxon";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createFlow, createGoal, createUser } from "../helpers/factories";

/**
 * #290: every read of today's goal progress counts the running timer, and
 * counts it the way its entry will count once the timer is stopped, so the
 * dashboard's ring, Goals widget and chart, `goal/progress`, the day page and
 * the calendar's today cell agree with each other while it runs, and none of
 * them moves when it stops (GOAL-1, USE-4, TST-4, COR-5).
 */

const ZONE = "America/New_York";
const HOUR = 3600;
/** 01:30 on Tuesday 2026-03-10 in New York (EDT). */
const NOW = DateTime.fromISO("2026-03-10T01:30:00", { zone: ZONE });
const TODAY = NOW.toISODate()!;
/** 23:00 the evening before: 1 h before midnight, 1.5 h after it. */
const FLOW_START = NOW.minus({ hours: 2, minutes: 30 }).toSeconds();

describe("today's progress with a running timer (#290)", () => {
	const goalService = resolve("goalService");
	const flowService = resolve("flowService");
	const percentageService = resolve("percentageService");
	const compositeService = resolve("compositeService");
	const dayRecordService = resolve("dayRecordService");

	afterEach(() => {
		vi.useRealTimers();
	});

	/** Today's duration on the one goal, as each screen reads it. */
	async function readToday(userId: number) {
		const record = await dayRecordService.getDayRecordsForRange(userId, TODAY, TODAY);
		return {
			goalProgress: (await goalService.getProgress(userId))[0]!.Duration,
			goalsWidget: (await percentageService.getTodayGoalStatuses(userId))[0]!.duration,
			dayPage: (await compositeService.getDayComposite(userId, TODAY)).goalStatuses[0]!.duration,
			calendar: record[0]!.goalStatuses[0]!.duration,
		};
	}

	async function readPercentages(userId: number) {
		const series = await percentageService.getTodayGoalCompletionSeries(userId);
		return {
			ring: await percentageService.getTodayPercentage(userId),
			chart: series.at(-1)!.Completion,
			dayPage: (await compositeService.getDayComposite(userId, TODAY)).dayPercentage,
			calendar: (await dayRecordService.getDayRecordsForRange(userId, TODAY, TODAY))[0]!.totalPercentage,
		};
	}

	it.each([
		// The entry will end today, so today owns all of it.
		["end_time", 2.5 * HOUR],
		// It started yesterday, so yesterday will own it.
		["start_time", 0],
		// Today owns the part after midnight.
		["split_time", 1.5 * HOUR],
	] as const)("counts a timer started before midnight as its entry, and the same after it is stopped (%s)", async (entryFillType, expected) => {
		vi.useFakeTimers({ toFake: ["Date"], now: NOW.toMillis() });

		const user = await createUser({ timezone: ZONE, entryFillType, percentageCalculationType: "weight_per_minute" });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: 4 * HOUR, maximum: null }], periodStart: FLOW_START - 86_400 });
		await createFlow(user.id, { bucketId, startTime: FLOW_START });

		const running = await readToday(user.id);
		const runningPercentages = await readPercentages(user.id);

		expect(running).toEqual({ goalProgress: expected, goalsWidget: expected, dayPage: expected, calendar: expected });
		const percentage = expected / (4 * HOUR) * 100;
		expect(runningPercentages.ring).toBeCloseTo(percentage, 6);
		expect(runningPercentages.chart).toBeCloseTo(percentage, 2);
		expect(runningPercentages.dayPage).toBeCloseTo(percentage, 6);
		expect(runningPercentages.calendar).toBeCloseTo(percentage, 6);

		expect(await flowService.stopFlow(user.id)).toBe(true);

		expect(await readToday(user.id)).toEqual(running);
		expect(await readPercentages(user.id)).toEqual(runningPercentages);
	});

	it("GOAL-1: the ring, the Goals widget and the chart agree with a stored entry and a timer on another goal", async () => {
		const noon = DateTime.fromISO("2026-03-10T13:00:00", { zone: ZONE });
		vi.useFakeTimers({ toFake: ["Date"], now: noon.toMillis() });

		const user = await createUser({ timezone: ZONE, percentageCalculationType: "weight_per_goal" });
		const work = await createBucket(user.id);
		const read = await createBucket(user.id);
		const periodStart = noon.minus({ days: 1 }).toSeconds();
		await createGoal(user.id, { bucketIds: [work], ranges: [{ minimum: 4 * HOUR, maximum: null }], periodStart });
		await createGoal(user.id, { bucketIds: [read], ranges: [{ minimum: HOUR / 2, maximum: null }], periodStart });
		await createEntry(user.id, { bucketId: work, startTime: noon.minus({ hours: 5 }).toSeconds(), endTime: noon.minus({ hours: 1 }).toSeconds() });
		await createFlow(user.id, { bucketId: read, startTime: noon.minus({ minutes: 30 }).toSeconds() });

		const percentages = await readPercentages(user.id);
		expect(percentages).toEqual({ ring: 100, chart: 100, dayPage: 100, calendar: 100 });

		const statuses = await percentageService.getTodayGoalStatuses(user.id);
		expect(statuses.map((goal) => [goal.duration, goal.status])).toEqual(
			expect.arrayContaining([[4 * HOUR, "complete"], [HOUR / 2, "complete"]]),
		);
	});

	it("leaves the timer out of yesterday's cached record, and the stop clears it so it is counted once banked", async () => {
		vi.useFakeTimers({ toFake: ["Date"], now: NOW.toMillis() });

		// Under start_time the timer's entry will belong to yesterday.
		const user = await createUser({ timezone: ZONE, entryFillType: "start_time", percentageCalculationType: "weight_per_minute" });
		const bucketId = await createBucket(user.id);
		await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: 4 * HOUR, maximum: null }], periodStart: FLOW_START - 86_400 });
		// An entry the day before yesterday makes yesterday reportable.
		await createEntry(user.id, { bucketId, startTime: FLOW_START - 86_400, endTime: FLOW_START - 86_400 + 60 });
		await createFlow(user.id, { bucketId, startTime: FLOW_START });

		const yesterday = NOW.minus({ days: 1 });
		const before = await dayRecordService.getDayRecord(user.id, yesterday);
		expect(before.goalStatuses[0]!.duration).toBe(0);

		expect(await flowService.stopFlow(user.id)).toBe(true);

		const after = await dayRecordService.getDayRecord(user.id, yesterday);
		expect(after.goalStatuses[0]!.duration).toBe(2.5 * HOUR);
	});
});
