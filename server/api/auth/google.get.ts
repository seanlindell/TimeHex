import authorizeRequest from "~/utils/authorizeRequest";

export default defineOAuthGoogleEventHandler({
  async onSuccess(event, { user }) {
    // user contains: email, email_verified, name, picture, sub (Google user ID)
    // tokens contains: access_token, refresh_token (if requested), id_token, etc.

    const userService = event.context.container.resolve("userService");

    const currentLoggedInUser = await authorizeRequest(event).catch(() => null);
    const existingUsers = await userService.getUsersByEmailOrGoogleId(user.email, user.sub);

    if (currentLoggedInUser) {
      if (existingUsers[0]!.GoogleId == null) {
        // link google account for existing logged in user
        await userService.linkGoogleAccount(currentLoggedInUser.id, user.sub);

        await setUserSession(event, {
          user: {
            id: existingUsers[0]!.Id,
            email: existingUsers[0]!.Email,
            username: existingUsers[0]!.Username,
            emailVerified: existingUsers[0]!.EmailVerified,
          },
          loggedInAt: Date.now(),
          maxAge: 60 * 60 * 24 * 3
        });
      }
      return sendRedirect(event, '/settings');
    }

    if (existingUsers.length > 0) {
      // Login with linked google account

      await setUserSession(event, {
        user: {
          id: existingUsers[0]!.Id,
          email: existingUsers[0]!.Email,
          username: existingUsers[0]!.Username,
          emailVerified: existingUsers[0]!.EmailVerified,
        },
        loggedInAt: Date.now(),
        maxAge: 60 * 60 * 24 * 100
      });
      return sendRedirect(event, '/dashboard');
    }

    // Signup new user with google account
    if (process.env.SIGNUPS_ENABLED !== "true") {
      return sendRedirect(event, '/login?error=Not accepting signups right now.');
    }

    const newUserId = await userService.createUser({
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
