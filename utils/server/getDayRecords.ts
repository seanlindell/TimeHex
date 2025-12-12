import { H3Event } from "h3";
import { DateTime } from "luxon";
import { settings, timeZones, dayRecords, dayRecordGoalInstances, timeGoals } from "~/db/schema";
import authorizeRequest from "../authorizeRequest";
import { db } from "~/db";
import { eq, and } from "drizzle-orm";
import type { User } from "#auth-utils";
import calculateDayRecord from "./calculateDayRecord";


export default async function (
	event: H3Event,
	date: DateTime,
  forceUpdate: boolean = false,
): Promise<{ totalPercentage: number | null, goalStatuses: { name: string | null, code: string | null, color: string | null, min: number | null, max: number | null, duration: number, weight: string | number | null }[] }> {

  // Create a base day record when the first entry of a day is added
  // By default, use the current time zone for the day start and end timezones
  // When creating a new day record, set the time zone of the previous day to the current time zone

  // This should be updated whenever an entry is added/edited
  // If a goal is added/edited, clear the day goal instances for the day record and replace, but only ever for the current day

  const user = await authorizeRequest(event);

  const userTimezone = await db
    .select({
      timezoneId: settings.timezone_id,
      timezoneName: timeZones.name,
    })
    .from(settings)
    .leftJoin(timeZones, eq(settings.timezone_id, timeZones.id))
    .where(eq(settings.user_id, user.id));

  const now = DateTime.now().setZone(userTimezone[0].timezoneName ?? "America/New_York");

  console.log("Evaluating Day Record for: ", date.toISO(), " now is: ", now.toISO());

  console.log("Is record for the future?", date.startOf("day").toISO(), now.toISO(), date.startOf("day") > now);
  if (date.startOf("day") > now) {
    console.log("Day is in future");
    await clearDayRecord(user, date);
    return {
      totalPercentage: null,
      goalStatuses: [],
    }
  }

  console.log("Is record for the day?", date.get('day'), now.get('day'), date.hasSame(now, "day"));
  if (date.hasSame(now, "day")) {
    console.log("Day is today");
    return await calculateLiveDayRecord(event, date);
  }
  else {
    console.log("Day is in the past");
    let cachedDayStats = await getCachedDayRecord(user, event, date);
    if (forceUpdate || cachedDayStats.totalPercentage == null) { 
      return createOrUpdateDayRecord(user, event, date);
    }
    return cachedDayStats;
  }
}

async function calculateLiveDayRecord(event: H3Event, date: DateTime) {
  return await calculateDayRecord(event, date);
}

async function getCachedDayRecord(user: User, event: H3Event, date: DateTime) {

  const dayRecord = await db
    .select({
      id: dayRecords.id,
      percentage: dayRecords.cached_percentage,
    })
    .from(dayRecords)
    .where(
      and(
        eq(dayRecords.user_id, user.id),
        eq(dayRecords.date, date.toISODate() ?? '')
      )
    );

    if (dayRecord.length === 0) {
      return {
        totalPercentage: null,
        goalStatuses: [],
      }
    }

    const goalStatuses = await db
      .select({
        name: timeGoals.name,
        code: timeGoals.code,
        color: timeGoals.color,
        weight: timeGoals.weight,
        min: dayRecordGoalInstances.cached_time_minimum,
        max: dayRecordGoalInstances.cached_time_maximum,
        duration: dayRecordGoalInstances.duration
      })
      .from(dayRecordGoalInstances)
      .leftJoin(timeGoals, eq(dayRecordGoalInstances.time_goal_id, timeGoals.id))
      .where(
        and(
          eq(dayRecordGoalInstances.day_record_id, dayRecord[0].id),
        )
      );

  return {
    totalPercentage: Number(dayRecord[0].percentage),
    goalStatuses: goalStatuses,
  }
}

async function createOrUpdateDayRecord(user: User, event: H3Event, date: DateTime) {

  const validIsoDate = date.toISODate();

  if (validIsoDate == null)
    throw new Error("Invalid date");

  const existingRecord = await db
    .select({
      id: dayRecords.id,
      percentage: dayRecords.cached_percentage,
    })
    .from(dayRecords)
    .where(
      and(
        eq(dayRecords.user_id, user.id),
        eq(dayRecords.date, validIsoDate)
      )
    );


  if (existingRecord.length > 0) {

    await db
      .delete(dayRecordGoalInstances)
      .where(
        eq(dayRecordGoalInstances.day_record_id, existingRecord[0].id)
      );

    await db
      .delete(dayRecords)
      .where(
        and(
          eq(dayRecords.user_id, user.id),
          eq(dayRecords.id, existingRecord[0].id)
        )
      );
  }

  const newRecord = await calculateDayRecord(event, date);

  const insertedNewDayRecord = await db
    .insert(dayRecords)
    .values({
      user_id: user.id,
      date: validIsoDate,
      cached_percentage: newRecord.totalPercentage.toFixed(2),
      last_updated: DateTime.now().toISO({ includeOffset: false }),
    })
    .returning({ id: dayRecords.id });

  await db
    .insert(dayRecordGoalInstances)
    .values(
      newRecord.goalStatuses.map((goalStatus) => {
        return {
          day_record_id: insertedNewDayRecord[0].id,
          time_goal_id: goalStatus.goalId,
          time_goal_exception: false,
          last_updated: DateTime.now().toISO({ includeOffset: false }),
          duration: goalStatus.duration,
          cached_time_minimum: goalStatus.min,
          cached_time_maximum: goalStatus.max,
        };
      }),
    );


  return newRecord;
}

async function clearDayRecord(user: User, date: DateTime) {

  const validIsoDate = date.toISODate();
  if (validIsoDate == null)
    throw new Error("Invalid date");

  const existingRecord = await db
    .select({
      id: dayRecords.id,
      percentage: dayRecords.cached_percentage,
    })
    .from(dayRecords)
    .where(
      and(
        eq(dayRecords.user_id, user.id),
        eq(dayRecords.date, validIsoDate)
      )
    );
  
  if (existingRecord.length > 0) {
    await db
      .delete(dayRecordGoalInstances)
      .where(
        eq(dayRecordGoalInstances.day_record_id, existingRecord[0].id)
      );

    await db
      .delete(dayRecords)
      .where(
        and(
          eq(dayRecords.user_id, user.id),
          eq(dayRecords.id, existingRecord[0].id)
        )
      );
  }
}
