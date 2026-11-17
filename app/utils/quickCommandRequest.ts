import type { QuickIntent } from "~~/shared/utils/quickEntry/types";

/** One request per action: the services remain the write/ownership authority. */
export function quickCommandRequest(
	intent: Exclude<QuickIntent, { Kind: "navigate" }>,
): { path: string; body?: Record<string, unknown> } {
	if (intent.Kind === "stop") return { path: "/api/flow/stop" };
	const body = {
		timeBucketId: intent.BucketId,
		description: intent.Description,
		newTags: intent.TagIds,
	};
	if (intent.Kind === "log")
		return {
			path: "/api/entry/create",
			body: { ...body, startTime: intent.StartTime, endTime: intent.EndTime },
		};
	if (intent.Kind === "switch")
		return {
			path: "/api/flow/split",
			body: { ...body, splitTimeAgo: intent.SplitTimeAgo },
		};
	return { path: "/api/flow/new", body };
}
