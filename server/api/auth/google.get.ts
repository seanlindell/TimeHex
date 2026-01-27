import { eq, or } from "drizzle-orm";
import { db } from "~~/shared/db";
import { users } from "~~/shared/db/schema";
import createUser from "~/utils/server/createUser";

export default defineOAuthGoogleEventHandler({
  async onSuccess(event, { user }) {
    // user contains: email, email_verified, name, picture, sub (Google user ID)
    // tokens contains: access_token, refresh_token (if requested), id_token, etc.
    
    // Find or create user in your database
    const existingUser = await db
      .select()
      .from(users)
      .where(
        or(
          eq(users.google_id, user.sub), 
          eq(users.email, user.email)
        ),
      );

    let userId;
    if (existingUser.length > 0) {
      // Update existing user with Google info if needed
      const activeUser = existingUser[0];

      await setUserSession(event, {
        user: {
          id: activeUser.id,
          email: activeUser.email,
          username: activeUser.username,
          emailVerified: activeUser.email_verified,
          // Add any other user data you need in the session
        },
        loggedInAt: Date.now(),
      });

      // Redirect to your app
      return sendRedirect(event, '/dashboard'); // or wherever you want
    } else {
      // Create new user
      const newUserId = await createUser({
        email: user.email as string,
        username: user.name as string,
        googleId: user.sub as string,
        emailVerified: true,
        password: undefined,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
      });
      userId = newUserId;
    }
    
    // Set user session
    await setUserSession(event, {
      user: {
        id: userId,
        email: user.email,
        username: user.name,
        emailVerified: user.email_verified,
        // Add any other user data you need in the session
      },
      loggedInAt: Date.now(),
    });

    // Redirect to your app
    return sendRedirect(event, '/dashboard'); // or wherever you want
  },
  
  // Optional: handle errors
  async onError(event, error) {
    console.error('Google OAuth error:', error);
    return sendRedirect(event, '/login?error=oauth_failed');
  },
});