import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { entryTags, timeBuckets, timeEntries } from "~~/shared/db/schema";
import { and, eq, gt, ilike, inArray, lt, asc, sql } from "drizzle-orm";
import formatDuration from "~/utils/formatDuration";

export default defineEventHandler(async (event) => {

  const user = await authorizeRequest(event);
  let { start, end, minDuration, maxDuration, bucketIds, description, tagIds } = getQuery(event);

  start = Math.floor(start as number);
  end = Math.floor(end as number);

  minDuration = Math.floor(minDuration as number);
  maxDuration = Math.floor(maxDuration as number);

  if (!Array.isArray(bucketIds)) {
    if (bucketIds == null) {
      bucketIds = [];
    }
    else {
      bucketIds = [bucketIds];
    }
  }

  if (!Array.isArray(tagIds)) {
    if (tagIds == null) {
      tagIds = [];
    }
    else {
      tagIds = [tagIds];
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

  const filters = [
    eq(timeEntries.user_id, user.id),
    eq(timeBuckets.user_id, user.id),
    gt(timeEntries.end_time, start),
    lt(timeEntries.end_time, end),
    gt(sql`${timeEntries.end_time} - ${timeEntries.start_time}`, minDuration),
    lt(sql`${timeEntries.end_time} - ${timeEntries.start_time}`, maxDuration)
  ];
  
  if (bucketIds.length > 0) {
    filters.push(inArray(timeEntries.time_bucket_id, bucketIds.map(Number)));
  }
  if (description) {
    filters.push(ilike(timeEntries.description, `%${description}%`));
  }
  if (tagIds.length > 0) {
    filters.push(inArray(entryTags.tag_id, tagIds.map(Number)));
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
    .leftJoin(entryTags, eq(timeEntries.id, entryTags.entry_id))
    .where(
      and(...filters),
    )
    .groupBy(timeEntries.id, timeBuckets.id)
    .orderBy(asc(timeEntries.start_time));

    const entryCount = query.length;
    const totalDuration = query.reduce((acc, entry) => acc + (entry.end_time - entry.start_time), 0);
    const formattedDuration = formatDuration(totalDuration);
  
  return { 
    query,
    entryCount,
    totalDuration,
    formattedDuration
  };
})
