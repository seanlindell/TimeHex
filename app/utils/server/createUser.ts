import { eq } from "drizzle-orm";
import { db } from "~~/shared/db";
import { settings, timeZones, users } from "~~/shared/db/schema";

export default async function createUser(userData: createUserType) : Promise<number> {

    const newUser = await db
        .insert(users)
        .values({
            username: userData.username,
            email: userData.email,
            password: userData.password ? await hashPassword(userData.password) : undefined,
            google_id: userData.googleId,
            email_verified: userData.emailVerified,
        })
        .returning({ id: users.id });

    const matchingTimezone = await db
        .select()
        .from(timeZones)
        .where(eq(timeZones.name, userData.timezone));

    const userTimezoneId =
        matchingTimezone.length > 0 ? matchingTimezone[0]!.id : 155;

    await db.insert(settings).values({
        user_id: newUser[0]!.id,
        timezone_id: userTimezoneId,
        entry_fill_type: "end_time",
    });

    return newUser[0]!.id;
}