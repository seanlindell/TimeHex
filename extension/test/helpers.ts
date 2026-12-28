import { normalizeTriggerDefinition, type TriggerDefinition } from "../../shared/triggers/definition";
import type { CurrentFlow, TodayProgress } from "../lib/api";

export function definition(overrides: Record<string, unknown> = {}): TriggerDefinition {
	return normalizeTriggerDefinition({
		version: 1,
		event: "open",
		match: { include: [{ kind: "domain", value: "youtube.com" }] },
		actions: [{ type: "startTimer", bucketId: 3 }],
		...overrides,
	});
}

export function flow(overrides: Partial<CurrentFlow> = {}): CurrentFlow {
	return {
		Id: 1,
		StartTime: 1_800_000_000,
		Duration: 0,
		Description: null,
		TimeBucketId: 3,
		TimeBucketName: "Leisure",
		TimeBucketCode: "LSR",
		TimeBucketColor: "#22c55e",
		Code: null,
		TextVersion: null,
		IsRunning: true,
		Tags: [7],
		...overrides,
	};
}

export function today(goals: Array<Partial<TodayProgress["Goals"][number]>>, percentage = 40): TodayProgress {
	return {
		Percentage: percentage,
		Goals: goals.map((goal, index) => ({
			GoalId: index + 1,
			Name: `Goal ${index + 1}`,
			Code: `G${index + 1}`,
			Color: "#000",
			Min: 3600,
			Max: null,
			Duration: 0,
			FormattedDuration: "00:00:00",
			Status: "incomplete",
			OverrideId: null,
			OverrideReason: null,
			GoalAddedUpdated: false,
			...goal,
		})),
	};
}
