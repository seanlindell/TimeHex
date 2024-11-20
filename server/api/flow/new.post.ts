import { timeEntries, timeFlow } from "~/src/db/schema";
import { db } from '~/src/index';
import { eq } from 'drizzle-orm';

export default defineEventHandler(async (event) => {
    
    const { user } = await requireUserSession(event);
    const { timeBucketId, description, startTime } = await readBody(event);

    // TODO: Validate all user inputs
    // TODO: Check if the timeBucketId belongs to the user

    const currentFlow = await db.select(
        {
            id: timeFlow.id,
            time_bucket_id: timeFlow.time_bucket_id,
            user_id: timeFlow.user_id,
            start_time: timeFlow.start_time,
            description: timeFlow.description,
        }
    ).from(timeFlow).where(eq(timeFlow.user_id, user.id));

    if (currentFlow.length > 0) {

        await db.insert(timeEntries).values({
            user_id: user.id,
            time_bucket_id: timeBucketId,
            description: description,
            start_time: currentFlow[0].start_time,
            end_time: Math.floor(Date.now() / 1000),
        });

        await db.update(timeFlow).set(
            {
            description: description,
            start_time: startTime ?? Math.floor(Date.now() / 1000),
            time_bucket_id: timeBucketId
            }
        ).where(eq(timeFlow.id, currentFlow[0].id));

        return {
            statusCode: 200,
            body: JSON.stringify({ message: 'Flow updated' }),
        };
    }

    await db.insert(timeFlow).values({
        user_id: user.id,
        time_bucket_id: timeBucketId,
        description: description,
        start_time: startTime ?? Math.floor(Date.now() / 1000),
    });

    return {
        statusCode: 200,
        body: JSON.stringify({ message: 'Flow created' }),
    };
});