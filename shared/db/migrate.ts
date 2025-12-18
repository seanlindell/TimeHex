import { db } from "#shared/db/index";
import { settings, timeGoalPeriods, timeGoals, timeZones, users, userTimezoneHistory } from "./schema";


let existingGoals = await db.select().from(timeGoals);

existingGoals.forEach(async (goal) => {
	await db.insert(timeGoalPeriods).values({
		time_goal_id: goal.id,
		user_id: goal.user_id,
		start_time: 0,
		end_time: null,
	});
});


let existingSettings = await db.select().from(settings);

existingSettings.forEach(async (settings) => {
	await db.insert(userTimezoneHistory).values({
		user_id: settings.user_id,
		timezone_id: settings.timezone_id,
		changed_at: Math.floor(0),
		changed_by: "system",
	});
});
