import { sql, eq, and, gt, lt } from 'drizzle-orm';
import type { H3Event } from 'h3'
import { db } from '#shared/db';
import { timeEntries, timeBuckets } from '#shared/db/schema';
import authorizeRequest from '../authorizeRequest';

export default async function (
  event: H3Event,
  startTimestamp: number,
  endTimestamp: number
): Promise<bucketTotalType[]> 
{  
  const user =  await authorizeRequest(event);

  const entries = await db
    .select({
      time_bucket_id: timeEntries.time_bucket_id,
      name: timeBuckets.name,
      code: timeBuckets.code,
      color: timeBuckets.color,      
      totalDuration: sql<number>`SUM(${timeEntries.end_time} - ${timeEntries.start_time})`.as('total_duration')
    })
    .from(timeEntries)
    .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
    .where(
      and(
        eq(timeEntries.user_id, user.id),
        gt(timeEntries.end_time, startTimestamp),
        lt(timeEntries.end_time, endTimestamp)
      )
    )
    .groupBy(timeEntries.time_bucket_id, timeBuckets.name, timeBuckets.code, timeBuckets.color)
    .orderBy(timeBuckets.code);
  
  return entries;
}
