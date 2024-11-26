import { db } from '~/src/index';
import { timeBuckets, timeFlows } from "~/src/db/schema";
import { eq } from 'drizzle-orm';

export default defineEventHandler(async (event) => {
  const { user } = await requireUserSession(event);

  const flow = await db.select()
  .from(timeFlows)
  .where(eq(timeFlows.user_id, user.id))
  .leftJoin(timeBuckets, eq(timeFlows.time_bucket_id, timeBuckets.id))
  .limit(1);

  if (flow.length < 1) {
    return null;
  }

  return flow[0]
})
