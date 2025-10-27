import getActiveGoals from "~/utils/server/getActiveGoals";
import getTimezonesForDay from "~/utils/server/getTimezonesForDay";
import { db } from "~/db";
import { timeGoals, timeGoalPeriods } from "~/db/schema";
import { eq, and, isNull, exists, inArray } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import getDayRecords from "~/utils/server/getDayRecords";
import { DateTime } from "luxon";
import calculateDayRecord from "~/utils/server/calculateDayRecord";
import getMultiTimezoneDayTimeStamps from "~/utils/getMultiTimezoneDayTimeStamps";

export default defineEventHandler(async (event) => {

  // let goalsAtTimestamp = await getActiveGoals(event, 1758418477);

  // return goalsAtTimestamp;


  // let timezones = await getTimezonesForDay(event, "2025-09-21");

  // const user = await authorizeRequest(event);

  // let timeGoalData = await getActiveGoals(event, 1758418419);

  //let data = getMultiTimezoneDayTimeStamps(DateTime.fromISO("2025-10-19"), 'America/New_York', 'America/New_York');

  //let data = await getDayRecords(event, DateTime.fromISO("2025-10-18"), true);

  //return data;
})
