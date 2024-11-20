import { timeEntries } from "~/src/db/schema";
import { db } from '~/src/index';
import { eq } from 'drizzle-orm';

export default defineEventHandler(async (event) => {

    const { user } = await requireUserSession(event);
    const { id, description, time_bucket_id, startTime, endTime } = await readBody(event);

    const entry = await db.select().from(timeEntries).where(eq(timeEntries.id, id));

    if (entry.length > 0 && entry[0].user_id !== user.id) {
      return {
        statusCode: 403,
        body: JSON.stringify({ message: 'You are not authorized to edit this entry' }),
      };
    }

    if (!entry) {
      return {
        statusCode: 404,
        body: JSON.stringify({ message: 'Entry not found' }),
      };
    }

    await db.update(timeEntries).set(
        {
            description: description,
            start_time: startTime ?? Math.floor(Date.now() / 1000),
            end_time: endTime ?? Math.floor(Date.now() / 1000),
            time_bucket_id: time_bucket_id,
        }
    ).where(eq(timeEntries.id, id));

    return {
      statusCode: 200,
      body: JSON.stringify({ message: 'Entry updated' }),
    };
    
});