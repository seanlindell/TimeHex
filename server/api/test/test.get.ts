/* eslint-disable @typescript-eslint/no-unused-vars */

import getActiveGoals from "~/utils/server/getActiveGoals";
import getTimezonesForDay from "~/utils/server/getTimezonesForDay";
import { db } from "#shared/db";
import { timeGoals, timeGoalPeriods, timeEntries, timeBuckets } from "#shared/db/schema";
import { eq, and, isNull, exists, inArray } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import getDayRecords from "~/utils/server/getDayRecords";
import { DateTime } from "luxon";
import calculateDayRecord from "~/utils/server/calculateDayRecord";
import getMultiTimezoneDayTimeStamps from "~/utils/getMultiTimezoneDayTimeStamps";
import { get } from "@nuxt/ui/runtime/utils/index.js";
import { time } from "drizzle-orm/mysql-core";

export default defineEventHandler(async (event) => {

  // try {
  //   const entries = await db.select({
  //         id: timeEntries.id,
  //         start_time: timeEntries.start_time,
  //         end_time: timeEntries.end_time,
  //         description: timeEntries.description,
  //         time_bucket_id: timeBuckets.id,
  //         time_bucket_name: timeBuckets.name,
  //         time_bucket_code: timeBuckets.code,
  //         time_bucket_color: timeBuckets.color,
  //       })
  //       .from(timeEntries)
  //       .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
  //       .where(eq(timeEntries.user_id, 1));

  //       return { entryCount: entries.length, entries };
  // }
  // catch (error) {
  //   console.log(error);
  //   return {
  //     statusCode: 500,
  //     body: JSON.stringify({ message: "An error occurred: " + error }),
  //   };
  // }

  return "Test Success";
})
