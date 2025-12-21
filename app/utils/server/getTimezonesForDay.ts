import type { H3Event } from 'h3'
import { db } from '#shared/db';
import { timeZones, userTimezoneHistory } from '#shared/db/schema';
import { eq, desc, and, lt } from 'drizzle-orm';
import authorizeRequest from '../authorizeRequest';

export default async function (
  event: H3Event,
	date: string
): Promise<{ startTimeZoneName: string, endTimeZoneName: string }> {
  const user = await authorizeRequest(event);
  
  const dayStartUTC = Math.floor(new Date(date + 'T00:00:00Z').getTime() / 1000);
  const dayEndUTC = Math.floor(new Date(date + 'T23:59:59Z').getTime() / 1000);

  const startTimeZoneId = await db.select({
    timezoneName: timeZones.name,
  })
  .from(userTimezoneHistory)
  .leftJoin(timeZones, eq(userTimezoneHistory.timezone_id, timeZones.id))
  .where(and(lt(userTimezoneHistory.changed_at, dayStartUTC), eq(userTimezoneHistory.user_id, user.id)))
  .orderBy(desc(userTimezoneHistory.changed_at))
  .limit(1);

  const endTimeZoneId = await db.select({
    timezoneName: timeZones.name,
  })
  .from(userTimezoneHistory)
  .leftJoin(timeZones, eq(userTimezoneHistory.timezone_id, timeZones.id))
  .where(and(lt(userTimezoneHistory.changed_at, dayEndUTC), eq(userTimezoneHistory.user_id, user.id)))
  .orderBy(desc(userTimezoneHistory.changed_at))
  .limit(1);

  return {
    startTimeZoneName: startTimeZoneId[0]!.timezoneName ?? "America/New_York",
    endTimeZoneName: endTimeZoneId[0]!.timezoneName ?? "America/New_York",
  }
}