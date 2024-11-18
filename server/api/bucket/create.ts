import { timeBuckets } from "~/src/db/schema";
import { db } from '~/src/index';

export default defineEventHandler(async (event) => {
    const { user } = await requireUserSession(event);

    await db.insert(timeBuckets).values({
      user_id: user.id,
      name: 'Test Bucket',
      code: 'test',
      color: '#000000',
    });

    return {
      statusCode: 200,
      body: JSON.stringify({ message: 'Login successful' }),
    };
  });