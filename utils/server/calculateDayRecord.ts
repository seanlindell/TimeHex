import { eq, and, gt, lt, sql, asc, isNull, is } from "drizzle-orm";
import { H3Event } from "h3";
import { DateTime } from "luxon";
import { db } from "~/db";
import {
	settings,
	timeZones,
	timeEntries,
	timeBuckets,
	timeFlows,
	timeGoals,
} from "~/db/schema";
import authorizeRequest from "../authorizeRequest";
import getMultiTimezoneDayTimeStamps from "../getMultiTimezoneDayTimeStamps";
import formatDuration from "../formatDuration";
import getTimezonesForDay from "../server/getTimezonesForDay";
import getActiveGoals from "./getActiveGoals";

export default async function (
	event: H3Event,
	date: DateTime,
): Promise<{ totalPercentage: number, goalStatuses: { goalId: number, name: string, code: string, color: string, min: number | null, max: number | null, duration: number, weight: number }[] }> {
	const user = await authorizeRequest(event);

	// TODO: Check for day records - create if not found

	const isoDate = date.toISODate();
	if (isoDate == null)
		throw new Error("Invalid date");
	
	const timezones = await getTimezonesForDay(event, isoDate);

	let { dayStart, dayEnd } = getMultiTimezoneDayTimeStamps(date, timezones.startTimeZoneName, timezones.endTimeZoneName);

	dayStart = Math.floor(dayStart);
	dayEnd = Math.floor(dayEnd);

	let entries = await db
		.select({
			id: timeEntries.id,
			start_time: timeEntries.start_time,
			end_time: timeEntries.end_time,
			description: timeEntries.description,
			time_bucket_id: timeBuckets.id,
			time_bucket_name: timeBuckets.name,
			time_bucket_code: timeBuckets.code,
			time_bucket_color: timeBuckets.color,
			formatted_duration: timeEntries.description,
		})
		.from(timeEntries)
		.leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
		.where(
			and(
				eq(timeEntries.user_id, user.id),
				gt(timeEntries.end_time, dayStart),
				lt(timeEntries.end_time, dayEnd),
				gt(sql`${timeEntries.end_time} - ${timeEntries.start_time}`, 0),
			),
		)
		.orderBy(asc(timeEntries.start_time));

	// TODO: Crop first and last entry if the setting is enabled

	let timeFlow = await db
		.select({
			id: timeFlows.id,
			start_time: timeFlows.start_time,
			end_time: timeFlows.start_time,
			description: timeFlows.description,
			time_bucket_id: timeBuckets.id,
			time_bucket_name: timeBuckets.name,
			time_bucket_code: timeBuckets.code,
			time_bucket_color: timeBuckets.color,
			formatted_duration: timeFlows.description,
		})
		.from(timeFlows)
		.where(eq(timeFlows.user_id, user.id))
		.leftJoin(timeBuckets, eq(timeFlows.time_bucket_id, timeBuckets.id));

	if (timeFlow.length > 0) {
		timeFlow[0].end_time = DateTime.now().toSeconds();
	}
	// TODO: Only add this if it's the curent day
	// entries.push(timeFlow[0]);

	const dayOfWeek = date.weekday;
	const isWeekend = dayOfWeek === 6 || dayOfWeek === 7;

	// TODO: Use a server new util to get the active goals based on goal periods
	const timeGoalData = await getActiveGoals(event, Math.floor(date.endOf("day").toSeconds()));

	let goalStatuses = [];

	for (const timeGoal of timeGoalData) {
		let sum = 0;

		for (const timeGoalBuckets of timeGoal.timeGoalBuckets) {
			for (const timeEntry of entries) {
				if (timeEntry.time_bucket_id === timeGoalBuckets.timeBucket.id) {
					sum += timeEntry.end_time - timeEntry.start_time;
				}
			}
		}

		let timeGoalMinRange: number | null = null;
		let timeGoalMaxRange: number | null = null;

		switch (timeGoal.timeGoalRanges[0]?.time_type) {
			case "all_days":
				timeGoalMinRange = timeGoal.timeGoalRanges[0].minimum;
				timeGoalMaxRange = timeGoal.timeGoalRanges[0].maximum;
				break;
			case "weekdays":
			case "weekends":
				timeGoalMinRange = timeGoal.timeGoalRanges[isWeekend ? 1 : 0].minimum;
				timeGoalMaxRange = timeGoal.timeGoalRanges[isWeekend ? 1 : 0].maximum;
				break;
			case "monday":
			case "tuesday":
			case "wednesday":
			case "thursday":
			case "friday":
			case "saturday":
			case "sunday":
				timeGoalMinRange = timeGoal.timeGoalRanges[dayOfWeek - 1].minimum;
				timeGoalMaxRange = timeGoal.timeGoalRanges[dayOfWeek - 1].maximum;
				break;
		}

		let goalStatus = "incomplete";
		let goalComplete = false;
		if (
			(timeGoalMaxRange == null || sum <= timeGoalMaxRange) &&
			(timeGoalMinRange == null || sum >= timeGoalMinRange)
		) {
			goalComplete = true;
			goalStatus = "complete";
		} else if (timeGoalMaxRange != null && sum > timeGoalMaxRange) {
			goalStatus = "over";
		}

		if (
			goalStatus === "incomplete" &&
			date.setZone(timezones.endTimeZoneName).endOf("day") > DateTime.now().setZone(timezones.endTimeZoneName).startOf("day")
		) {
			goalStatus = "fail";
		}

		goalStatuses.push({
			goalId: timeGoal.id,
			name: timeGoal.name,
			code: timeGoal.code,
			color: timeGoal.color,
			weight: Number(timeGoal.weight),
			min: timeGoalMinRange,
			max: timeGoalMaxRange,
			status: goalStatus,
			complete: goalComplete,
			duration: sum,
			formattedDuration: formatDuration(sum),
		});
	}

	const dayPercentageCalculationType = await db
		.select(
			{ 
				goal_percentage_calculation_type: settings.goal_percentage_calculation_type 
			})
		.from(settings)
		.where(eq(settings.user_id, user.id));


	if (dayPercentageCalculationType[0].goal_percentage_calculation_type === "weight_per_goal") {
		if (goalStatuses.length === 0) 
			return {
				totalPercentage: 0,
				goalStatuses: [],
			};
		let completedGoals = 0;
		let goalWeightDenominator = 0;
		for (const goal of goalStatuses) {
			goalWeightDenominator += goal.weight;
			if (goal.complete) {
				completedGoals += goal.weight;
			} else {
				if (goal.max != null && goal.duration > goal.max && goal.max > 0) {
					completedGoals -= goal.weight * (goal.duration - goal.max) / goal.max;
				} else if (goal.min != null && goal.duration < goal.min && goal.min > 0) {
					completedGoals += goal.weight * goal.duration / goal.min;
				}
			}
		}
		return {
				totalPercentage: (completedGoals / goalWeightDenominator) * 100,
				goalStatuses: goalStatuses,
			};
	}

	if (dayPercentageCalculationType[0].goal_percentage_calculation_type === "weight_per_minute") {
		if (goalStatuses.length === 0) 
			return {
				totalPercentage: 0,
				goalStatuses: [],
			};
		let minimumGoalTime = 0;
		let actualGoalTime = 0;
		for (const goal of goalStatuses) {
			minimumGoalTime += (goal.min ?? 0) * goal.weight;
			if (goal.status === "complete") {
				actualGoalTime += (goal.min ?? 0) * goal.weight;
			}
			else if (goal.status === "over") {
				actualGoalTime -= (goal.duration - (goal.max ?? 0)) * goal.weight;  
			}
			else {
				actualGoalTime += goal.duration * goal.weight;
			}

		}
		return {
				totalPercentage: (actualGoalTime / minimumGoalTime) * 100,
				goalStatuses: goalStatuses,
			};
	}

	return {
			totalPercentage: 0,
			goalStatuses: [],
		};	
}
