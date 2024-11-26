import { db } from '~/src/index';
import { timeEntries, timeBuckets } from "~/src/db/schema";
import { eq, lt, gt, and } from 'drizzle-orm';

export default defineEventHandler(async (event) => {
    const { user } = await requireUserSession(event);

    // First second of the current day
    const startTimeStamp = Math.floor((Date.now() / 1000) - 24 * 60 * 60); 

    const entries = await db.select()
    .from(timeEntries)
    .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
    .where(
        and(
            eq(timeEntries.user_id, user.id), 
            gt(timeEntries.start_time, startTimeStamp)
        )
    );

    return entries;
});