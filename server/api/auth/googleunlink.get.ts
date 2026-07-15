import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {

    const currentLoggedInUser = await authorizeRequest(event).catch(() => null);

    if (!currentLoggedInUser) {
        return sendRedirect(event, '/login');
    }

    const userService = event.context.container.resolve("userService");

    const databaseUser = await userService.getUserById(currentLoggedInUser.id);

    if (databaseUser == null || (databaseUser.Password == null && databaseUser.AppleId == null)) {
        return sendRedirect(event, '/settings?autherror=Cannot unlink only login method');
    }

    if (databaseUser.GoogleId != null) {
        await userService.unlinkGoogleAccount(currentLoggedInUser.id);
    }

    await clearUserSession(event);

    await setUserSession(event, {
        user: {
          id: databaseUser.Id,
          email: databaseUser.Email,
          username: databaseUser.Username,
          emailVerified: databaseUser.EmailVerified
        },
        loggedInAt: Date.now(),
        maxAge: 60 * 60 * 24 * 100
      });

    return sendRedirect(event, '/settings');

});
