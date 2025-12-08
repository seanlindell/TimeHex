import { sql, eq, and, gt, lt } from 'drizzle-orm';
import type { H3Event } from 'h3'
import { db } from '~/db';
import { timeEntries, timeBuckets } from '~/db/schema';
import authorizeRequest from '../authorizeRequest';

export default async function (
  event: H3Event,
  startTimestamp: number,
  endTimestamp: number
): Promise<{
      time_bucket_id: number;
      name: string | null;
      code: string | null;
      color: string | null;
      totalDuration: number;
  }[]> 
{  
  const user =  await authorizeRequest(event);

  console.log(startTimestamp, endTimestamp);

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
