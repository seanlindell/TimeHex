import {
	minutesOfDay,
	WEEKDAYS,
	type Comparison,
	type TriggerCondition,
	type TriggerConditionGroup,
} from "../../../shared/triggers/definition";
import type { CurrentFlow, WhatNextView } from "../api";

/**
 * What a condition is judged against. `undefined` means "not known": the
 * account is not connected, or the server could not be reached. A condition
 * that needs an unknown value is itself unknown, and a trigger fires only
 * when its conditions are known to hold, so an offline browser never starts
 * a timer on a guess. Conditions on the clock never need the server.
 */
export type ConditionContext = {
	/** The browser's clock: times of day and weekdays are read from it. */
	now: Date;
	/** The server's clock in Unix seconds, for how long the timer has run. */
	serverNowSeconds: number;
	flow: CurrentFlow | undefined;
	whatNext: WhatNextView | undefined;
	/** Seconds logged in a bucket today, the running timer included; undefined when unknown. */
	bucketSeconds: (bucketId: number) => number | undefined;
};

/** true, false, or null for "not known". */
export type Truth = boolean | null;

/** What the server has to be asked before `group` can be judged. */
export type ConditionNeeds = { flow: boolean; whatNext: boolean; bucketTotals: boolean };

export function conditionNeeds(group: TriggerConditionGroup): ConditionNeeds {
	const needs: ConditionNeeds = { flow: false, whatNext: false, bucketTotals: false };
	const visit = (condition: TriggerCondition): void => {
		switch (condition.type) {
			case "group":
				condition.conditions.forEach(visit);
				break;
			case "timerRunning":
			case "timerBucket":
			case "timerTag":
			case "timerDuration":
				needs.flow = true;
				break;
			case "goalStatus":
			case "goalProgress":
			case "dayCompletion":
				needs.whatNext = true;
				break;
			case "bucketTime":
				needs.bucketTotals = true;
				needs.flow = true;
				break;
			case "timeOfDay":
			case "weekday":
				break;
		}
	};
	visit(group);
	return needs;
}

export function mergeNeeds(all: ConditionNeeds[]): ConditionNeeds {
	return {
		flow: all.some((needs) => needs.flow),
		whatNext: all.some((needs) => needs.whatNext),
		bucketTotals: all.some((needs) => needs.bucketTotals),
	};
}

function compare(value: number, comparison: Comparison, threshold: number): boolean {
	return comparison === "atLeast" ? value >= threshold : value < threshold;
}

function inTimeWindow(now: Date, from: string, to: string): boolean {
	const minute = now.getHours() * 60 + now.getMinutes();
	const start = minutesOfDay(from);
	const end = minutesOfDay(to);
	return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

/** `none` of a group is "not any"; an empty group holds. Unknowns combine as in three-valued logic. */
function combine(match: TriggerConditionGroup["match"], values: Truth[]): Truth {
	const any: Truth = values.includes(true) ? true : values.includes(null) ? null : false;
	switch (match) {
		case "all":
			return values.includes(false) ? false : values.includes(null) ? null : true;
		case "any":
			return any;
		case "none":
			return any == null ? null : !any;
	}
}

export function evaluateCondition(condition: TriggerCondition, context: ConditionContext): Truth {
	switch (condition.type) {
		case "group":
			return combine(condition.match, condition.conditions.map((child) => evaluateCondition(child, context)));
		case "timeOfDay":
			return inTimeWindow(context.now, condition.from, condition.to);
		case "weekday":
			return condition.days.includes(WEEKDAYS[(context.now.getDay() + 6) % 7]!);
		case "timerRunning":
			return context.flow == null ? null : context.flow.IsRunning === condition.running;
		case "timerBucket": {
			const flow = context.flow;
			if (flow == null) return null;
			return flow.IsRunning && flow.TimeBucketId != null && condition.bucketIds.includes(flow.TimeBucketId);
		}
		case "timerTag": {
			const flow = context.flow;
			if (flow == null) return null;
			return flow.IsRunning && flow.Tags.includes(condition.tagId);
		}
		case "timerDuration": {
			const flow = context.flow;
			if (flow == null) return null;
			if (!flow.IsRunning || flow.StartTime == null) return false;
			const minutes = Math.max(0, context.serverNowSeconds - flow.StartTime) / 60;
			return compare(minutes, condition.compare, condition.minutes);
		}
		case "goalStatus": {
			const goals = context.whatNext?.Goals;
			if (goals == null) return null;
			switch (condition.scope) {
				case "goal":
					return goals.some((goal) => goal.GoalId === condition.goalId && goal.Status === condition.status);
				case "any":
					return goals.some((goal) => goal.Status === condition.status);
				case "every":
					return goals.every((goal) => goal.Status === condition.status);
			}
			return null;
		}
		case "goalProgress": {
			const goals = context.whatNext?.Goals;
			if (goals == null) return null;
			const goal = goals.find((candidate) => candidate.GoalId === condition.goalId);
			const target = goal == null ? null : goal.Minimum ?? goal.Maximum;
			if (goal == null || target == null || target <= 0) return false;
			return compare((goal.Duration / target) * 100, condition.compare, condition.percent);
		}
		case "dayCompletion": {
			const percentage = context.whatNext?.CurrentPercentage;
			if (percentage == null) return null;
			return compare(percentage, condition.compare, condition.percent);
		}
		case "bucketTime": {
			const seconds = context.bucketSeconds(condition.bucketId);
			if (seconds == null) return null;
			return compare(seconds / 60, condition.compare, condition.minutes);
		}
	}
}
