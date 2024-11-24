import { db } from '~/src/index';
import { timeEntries, timeBuckets } from "~/src/db/schema";
import { eq, lt, gt, and } from 'drizzle-orm';

export default defineEventHandler(async (event) => {
    const { user } = await requireUserSession(event);

    // First second of the current day
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startTimeStamp = startOfDay.getTime() / 1000;

    // Last second of the current day
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, -1);
    const endTimeStamp = endOfDay.getTime() / 1000;

    const entries = await db.select()
    .from(timeEntries)
    .leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
    .where(
        and(
            eq(timeEntries.user_id, user.id), 
            gt(timeEntries.start_time, startTimeStamp),
            lt(timeEntries.end_time, endTimeStamp)
        )
    );

    return entries;
});