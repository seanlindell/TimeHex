import { eq, or } from "drizzle-orm";
import { db } from "~~/shared/db";
import { users } from "~~/shared/db/schema";
import createUser from "~/utils/server/createUser";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineOAuthGoogleEventHandler({
  async onSuccess(event, { user }) {
    // user contains: email, email_verified, name, picture, sub (Google user ID)
    // tokens contains: access_token, refresh_token (if requested), id_token, etc.
    
    const currentLoggedInUser = await authorizeRequest(event).catch(() => null);
    const existingUser = await db
      .select()
      .from(users)
      .where(
        or(
          eq(users.email, user.email),
          eq(users.google_id, user.sub)
        )
      );

    if (currentLoggedInUser) {
      if (existingUser[0]!.google_id == null) {
        // link google account for existing logged in user
        await db.update(users).set({ google_id: user.sub }).where(eq(users.id, currentLoggedInUser.id));

        await setUserSession(event, {
          user: {
            id: existingUser[0]!.id,
            email: existingUser[0]!.email,
            username: existingUser[0]!.username,
            emailVerified: existingUser[0]!.email_verified,
          },
          loggedInAt: Date.now(),
          maxAge: 60 * 60 * 24 * 3
        });
      }
      return sendRedirect(event, '/settings');
    }

    if (existingUser.length > 0) {
      // Login with linked google account

      await setUserSession(event, {
        user: {
          id: existingUser[0]!.id,
          email: existingUser[0]!.email,
          username: existingUser[0]!.username,
          emailVerified: existingUser[0]!.email_verified,
        },
        loggedInAt: Date.now(),
        maxAge: 60 * 60 * 24 * 100
      });
      return sendRedirect(event, '/dashboard');
    }

    // Signup new user with google account
    const newUserId = await createUser({
        email: user.email as string,
        username: user.name as string,
        googleId: user.sub as string,
        emailVerified: true,
        password: undefined,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
      });

    await setUserSession(event, {
      user: {
        id: newUserId,
        email: user.email,
        username: user.name,
        emailVerified: user.email_verified,
      },
      loggedInAt: Date.now(),
      maxAge: 60 * 60 * 24 * 100
    });

    return sendRedirect(event, '/dashboard');
  },
  
  // Optional: handle errors
  async onError(event, error) {
    console.error('Google OAuth error:', error);
    return sendRedirect(event, '/login?error=google_oauth_failed');
  },
});