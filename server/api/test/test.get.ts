/* eslint-disable @typescript-eslint/no-unused-vars */

import getActiveGoals from "~/utils/server/getActiveGoals";
import getTimezonesForDay from "~/utils/server/getTimezonesForDay";
import { db } from "#shared/db";
import { timeGoals, timeGoalPeriods } from "#shared/db/schema";
import { eq, and, isNull, exists, inArray } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import getDayRecords from "~/utils/server/getDayRecords";
import { DateTime } from "luxon";
import calculateDayRecord from "~/utils/server/calculateDayRecord";
import getMultiTimezoneDayTimeStamps from "~/utils/getMultiTimezoneDayTimeStamps";
import { get } from "@nuxt/ui/runtime/utils/index.js";

export default defineEventHandler(async (event) => {

  const query = getQuery(event);

  const date = query.date;

  // let goalsAtTimestamp = await getActiveGoals(event, 1758418477);

  // return goalsAtTimestamp;


  // let timezones = await getTimezonesForDay(event, "2025-09-21");

  // const user = await authorizeRequest(event);

  // let timeGoalData = await getActiveGoals(event, 1758418419);

  //let data = getMultiTimezoneDayTimeStamps(DateTime.fromISO("2025-10-19"), 'America/New_York', 'America/New_York');

  const dateTime = DateTime.fromISO(date?.toString() ?? "2025-11-14")

  const data = await calculateDayRecord(event, dateTime);

  const isoDate = dateTime.toISODate();
  if (isoDate == null)
    throw new Error("Invalid date");
  
  const timezones = await getTimezonesForDay(event, isoDate);

  let { dayStart, dayEnd } = getMultiTimezoneDayTimeStamps(dateTime, timezones.startTimeZoneName, timezones.endTimeZoneName);

  
  dayStart = Math.floor(dayStart);
  dayEnd = Math.floor(dayEnd);

  // let data = await getDayRecords(event, DateTime.fromISO("2025-11-15"), false);

  return { data, dayStart, dayEnd, timezones };
})
