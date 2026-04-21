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

  const finalTimeZone = userTimezone[0]!.timezoneName ?? "America/New_York";
  const dt = DateTime.now().setZone(finalTimeZone);


  const dayPercentage = await getDayPercentage(event, dt);

  return { 
    percentage: dayPercentage 
  };
})
