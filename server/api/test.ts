import { db } from '~/src/index';
import { users } from '~/src/db/schema';

export default defineEventHandler(async (event) => {

    console.log('Hello World!');

    await db.insert(users).values({
      name: 'Sean Lindell',
      age: 25,
      email: 'sean@lindell.dev',
    });

    return {
      statusCode: 200,
      body: JSON.stringify({ message: 'Hello World!' }),
    };
  })
  