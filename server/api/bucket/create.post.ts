import { timeBuckets } from "~/src/db/schema";
import { db } from '~/src/index';

export default defineEventHandler(async (event) => {
    const { user } = await requireUserSession(event);
    const { name, code, color } = await readBody(event);

    await db.insert(timeBuckets).values({
      user_id: user.id,
      name: name,
      code: code,
      color: color
    });

    return {
      statusCode: 200,
      body: JSON.stringify({ message: 'Login successful' }),
    };
  });