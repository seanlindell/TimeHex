import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { users } from "~~/shared/db/schema";

export default defineEventHandler(async (event) => {

    const currentLoggedInUser = await authorizeRequest(event).catch(() => null);

    
    if (!currentLoggedInUser) {
        return sendRedirect(event, '/login');
    }
    
    const databaseUser = await db
        .select()
        .from(users)
        .where(eq(users.id, currentLoggedInUser.id));

    if (databaseUser[0].password == null) {
        return sendRedirect(event, '/settings?autherror=Cannot unlink only login method');
    }

    if (currentLoggedInUser && databaseUser[0].google_id != null) {
        await db.update(users).set({ google_id: null }).where(eq(users.id, currentLoggedInUser.id));
    }

    await clearUserSession(event);

    await setUserSession(event, {
        user: {
          id: databaseUser[0].id,
          email: databaseUser[0].email,
          username: databaseUser[0].username,
          emailVerified: databaseUser[0].email_verified        
        },
        loggedInAt: Date.now(),
        maxAge: 60 * 60 * 24 * 100
      });

    return sendRedirect(event, '/settings');

});