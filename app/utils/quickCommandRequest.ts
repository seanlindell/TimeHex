import type { QuickIntent } from "~~/shared/utils/quickEntry/types";

/**
 * One request per action: the services remain the write/ownership authority.
 * A start or switch names the timer its preview was built from
 * (`expectedStartTime`), so a timer changed meanwhile in another tab or on
 * another device refuses it instead of being banked and replaced unseen.
 */
export function quickCommandRequest(
	intent: Exclude<QuickIntent, { Kind: "navigate" }>,
): { path: string; body?: Record<string, unknown> } {
	if (intent.Kind === "stop")
		return {
			path: "/api/flow/stop",
			body: { expectedStartTime: intent.ExpectedStartTime },
		};
	const body = {
		timeBucketId: intent.BucketId,
		description: intent.Description,
		newTags: intent.TagIds,
	};
	if (intent.Kind === "log")
		return {
			path: "/api/entry/create",
			body: { ...body, startTime: intent.StartTime, endTime: intent.EndTime, quickEntry: true },
		};
	if (intent.Kind === "switch")
		return {
			path: "/api/flow/split",
			body: {
				...body,
				splitTimeAgo: intent.SplitTimeAgo,
				expectedStartTime: intent.ExpectedStartTime,
			},
		};
	return { path: "/api/flow/new", body: { ...body, expectedStartTime: null } };
}
