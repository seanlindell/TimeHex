import { normalizeTriggerDefinition, type TriggerDefinition } from "../../shared/triggers/definition";
import type { CurrentFlow, WhatNextView } from "../lib/api";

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

export function whatNext(goals: Array<Partial<WhatNextView["Goals"][number]>>, percentage = 40): WhatNextView {
	return {
		RequestedSeconds: 1800,
		WindowSeconds: 1800,
		EndsAtMidnight: false,
		SecondsLeftToday: 36_000,
		CalculationType: "weight_per_goal",
		CurrentPercentage: percentage,
		RunningBucketId: null,
		Suggestions: [],
		Goals: goals.map((goal, index) => ({
			GoalId: index + 1,
			Name: `Goal ${index + 1}`,
			Code: `G${index + 1}`,
			Color: "#000",
			Weight: 1,
			Minimum: 3600,
			Maximum: null,
			Duration: 0,
			Status: "incomplete",
			RemainingToMinimum: 3600,
			RoomBeforeMaximum: null,
			MinimumReachableToday: true,
			...goal,
		})),
	} as WhatNextView;
}
