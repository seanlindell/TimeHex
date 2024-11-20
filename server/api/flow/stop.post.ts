import { db } from '~/src/index';
import { timeEntries, timeFlows } from '~/src/db/schema';
import { eq } from 'drizzle-orm/expressions';

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event);
  
  const currentFlow = await db.select().from(timeFlows).where(eq(timeFlows.user_id, user.id));

  if (currentFlow.length === 0) {
    return {
      statusCode: 404,
      body: JSON.stringify({ message: 'No flows found' }),
    };
  }

  await db.insert(timeEntries).values(
    {
        user_id: user.id,
        time_bucket_id: currentFlow[0].time_bucket_id,
        description: currentFlow[0].description,
        start_time: currentFlow[0].start_time,
        end_time: Math.floor(Date.now() / 1000),
    })

  await db.delete(timeFlows).where(eq(timeFlows.user_id, user.id));

  return {
    statusCode: 200,
    body: JSON.stringify({ message: `Stop flow success` }),
  };
});