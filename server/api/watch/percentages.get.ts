import { eq } from "drizzle-orm";
import { DateTime } from "luxon";
import { db } from "#shared/db";
import { settings, timeZones } from "#shared/db/schema";
import authorizeRequest from "~/utils/authorizeRequest";
import getDayPercentage from "~/utils/server/getDayPercentage";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const userTimezone = await db
		.select({
			timezoneId: settings.timezone_id,
			timezoneName: timeZones.name,
		})
		.from(settings)
		.leftJoin(timeZones, eq(settings.timezone_id, timeZones.id))
		.where(eq(settings.user_id, user.id));

	const today = DateTime.now().setZone(
		userTimezone[0]!.timezoneName ?? "America/New_York",
	);
	const last7Days = [];

	for (let i = 6; i >= 0; i--) {
		last7Days.push(today.minus({ days: i }));
	}

	const dayPercentages = [];

	for (const day of last7Days) {
		dayPercentages.push({
			date: day.toFormat("MM/dd"),
			day: day.toFormat("ccc"),
			percentage: (await getDayPercentage(event, day)).toFixed(0) + "%",
		});
	}

	return dayPercentages;
});
