import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { timeBuckets, timeEntries } from "~~/shared/db/schema";
import { and, eq, gt, ilike, inArray, lt } from "drizzle-orm";
import formatDuration from "~/utils/formatDuration";

export default defineEventHandler(async (event) => {

  const user = await authorizeRequest(event);
  let { start, end, bucketIds, description } = getQuery(event);

  start = Math.floor(start as number);
  end = Math.floor(end as number);
  
  if (!Array.isArray(bucketIds)) {
    if (bucketIds == null) {
      bucketIds = [];
    }
    else {
      bucketIds = [bucketIds];
    }
  }

  if (!description) {
    description = null;
  }
  else {
    description = description as string;
  }

  // TODO: imporve validation with zod

  if (start == undefined || end == undefined) {
    return {
      statusCode: 400,
      body: JSON.stringify({ message: "Invalid timestamp" }),
    };
  }

  console.log("Query params:", { start, end, bucketIds, description });

  const filters = [
    eq(timeEntries.user_id, user.id),
    eq(timeBuckets.user_id, user.id),
    gt(timeEntries.end_time, start),
    lt(timeEntries.end_time, end)
  ];
  
  if (bucketIds.length > 0) {
    filters.push(inArray(timeEntries.time_bucket_id, bucketIds.map(Number)));
  }
  if (description) {
    filters.push(ilike(timeEntries.description, `%${description}%`));
  }

  const query = await db.select({
      id: timeEntries.id,
      start_time: timeEntries.start_time,
      end_time: timeEntries.end_time,
      description: timeEntries.description,
      time_bucket_id: timeBuckets.id,
      time_bucket_name: timeBuckets.name,
      time_bucket_code: timeBuckets.code,
      time_bucket_color: timeBuckets.color,
    })
    .from(timeEntries)
    .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
    .where(
      and(...filters),
    );

    const entryCount = query.length;
    const totalDuration = query.reduce((acc, entry) => acc + (entry.end_time - entry.start_time), 0);
    const formattedDuration = formatDuration(totalDuration);
  
  return { 
    statusCode: 200, 
    body: {
        query,
        entryCount,
        totalDuration,
        formattedDuration
    } 
  };
})
