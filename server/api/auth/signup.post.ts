import { db } from '~/src/index';
import { users } from '~/src/db/schema';

export default defineEventHandler(async (event) => {

  const { name, email, password } = await readBody(event);
  //console.log(email, password);

  await db.insert(users).values({
    name: name,
    age: 25,
    email: email,
    password: await hashPassword(password),
  });

  return {
    statusCode: 200,
    body: JSON.stringify({ message: 'Login successful' }),
  };
});