import { timeFlows } from "~/src/db/schema";
import { db } from '~/src/index';
import { eq } from 'drizzle-orm';

export default defineEventHandler(async (event) => {
    
    const { user } = await requireUserSession(event);
    const { timeBucketId, description, startTime } = await readBody(event);

    // TODO: Validate all user inputs
    // TODO: Check if the timeBucketId belongs to the user

    await db.update(timeFlows).set(
        {
        description: description,
        start_time: startTime ?? Math.floor(Date.now() / 1000),
        time_bucket_id: timeBucketId,
        }
    ).where(eq(timeFlows.user_id, user.id));

    return {
        statusCode: 200,
        body: JSON.stringify({ message: 'Flow updated' }),
    };
});