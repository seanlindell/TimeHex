import type { fullTimeGoalType } from "~~/shared/types/fullTimeGoal.interface";
import type { EntryWithBucket } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { GoalOverride } from "~~/shared/types/repository/GoalOverride";

type GoalRangeType = fullTimeGoalType["timeGoalRanges"][number]["time_type"];

/**
 * Build a `fullTimeGoalType` with sensible defaults. Each bucket id becomes a
 * goal bucket; `ranges` are the per-day-type min/max windows used by the
 * percentage/progress math.
 */
export function buildFullTimeGoal(overrides: {
	id?: number;
	name?: string;
	code?: string;
	color?: string;
	weight?: string;
	bucketIds?: number[];
	ranges?: { minimum: number | null; maximum: number | null; time_type: GoalRangeType }[];
	periodStart?: number;
	periodEnd?: number | null;
}): fullTimeGoalType {
	const id = overrides.id ?? 1;
	const bucketIds = overrides.bucketIds ?? [10];
	const ranges = overrides.ranges ?? [{ minimum: null, maximum: null, time_type: "all_days" }];

	return {
		id,
		name: overrides.name ?? `Goal ${id}`,
		code: overrides.code ?? `G${id}`,
		color: overrides.color ?? "#fff",
		user_id: 1,
		favorite: false,
		weight: overrides.weight ?? "1",
		hash: null,
		timeGoalBuckets: bucketIds.map((bucketId, index) => ({
			id: index + 1,
			time_bucket_id: bucketId,
			time_goal_id: id,
			timeBucket: {
				id: bucketId,
				code: `B${bucketId}`,
				name: `Bucket ${bucketId}`,
				user_id: 1,
				color: "#000",
			},
		})),
		timeGoalRanges: ranges.map((range, index) => ({
			id: index + 1,
			time_goal_id: id,
			minimum: range.minimum,
			maximum: range.maximum,
			time_type: range.time_type,
		})),
		timeGoalPeriods: [{ id: 1, user_id: 1, time_goal_id: id, start_time: overrides.periodStart ?? 0, end_time: overrides.periodEnd ?? null }],
	};
}

/** Build a goal-override row in the shape the repository returns. */
export function buildGoalOverride(overrides: Partial<GoalOverride> = {}): GoalOverride {
	return {
		id: 1,
		time_goal_id: 1,
		date: "2026-06-10",
		minimum: null,
		maximum: null,
		reason: "One-off change",
		...overrides,
	};
}

/** Build an entry-with-bucket row in the shape repositories return. */
export function buildEntryWithBucket(overrides: Partial<EntryWithBucket> & { id: number }): EntryWithBucket {
	return {
		start_time: 0,
		end_time: 0,
		description: null,
		time_bucket_id: null,
		time_bucket_name: null,
		time_bucket_code: null,
		time_bucket_color: null,
		...overrides,
	};
}
