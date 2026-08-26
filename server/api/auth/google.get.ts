import authorizeRequest from "~/utils/authorizeRequest";

const LINK_CONFLICT_MESSAGE = "This sign-in method cannot be linked";

export default defineOAuthGoogleEventHandler({
  async onSuccess(event, { user }) {
    // `sub` is Google's stable identity. Email is used only as a verified
    // fallback for an existing, not-yet-linked account.
    if (typeof user.sub !== "string" || typeof user.email !== "string") {
      return sendRedirect(event, "/login?error=google_oauth_failed");
    }

    const identity = {
      GoogleUserId: user.sub,
      Email: user.email,
      EmailVerified: user.email_verified === true,
      Username: typeof user.name === "string" && user.name.trim().length > 0
        ? user.name.trim()
        : user.email.split("@")[0]!,
    };

    const userService = event.context.container.resolve("userService");
    const currentLoggedInUser = await authorizeRequest(event).catch(() => null);
    const queryState = getQuery(event).state;
    const callbackState = typeof queryState === "string" && queryState.length > 0 ? queryState : null;
    const expectedLinkState = getCookie(event, "google_link_state") ?? null;
    const linkUserToken = getCookie(event, "google_link_user") ?? null;
    const expectedSigninState = getCookie(event, "google_signin_state") ?? null;
    const validLinkState = callbackState != null && callbackState === expectedLinkState;
    const validSigninState = callbackState != null && callbackState === expectedSigninState;

    if (validLinkState) {
      deleteCookie(event, "google_link_state", { path: "/" });
      deleteCookie(event, "google_link_user", { path: "/" });

      const appleAuthService = event.context.container.resolve("appleAuthService");
      const linkUserId = linkUserToken == null
        ? null
        : await appleAuthService.verifyLinkToken(linkUserToken);
      if (currentLoggedInUser == null) {
        return sendRedirect(event, "/login?error=Google link attempt expired, please try again");
      }
      if (linkUserId !== currentLoggedInUser.id) {
        return sendRedirect(event, "/settings?autherror=Google link attempt expired, please try again");
      }

      const outcome = await userService.tryLinkGoogleAccount(linkUserId, identity);

      // Do not replace the active session during linking. In particular, the
      // provider email may belong to a different local account.
      return outcome === "linked"
        ? sendRedirect(event, "/settings")
        : sendRedirect(event, `/settings?autherror=${encodeURIComponent(LINK_CONFLICT_MESSAGE)}`);
    }

    if (!validSigninState) {
      return currentLoggedInUser == null
        ? sendRedirect(event, "/login?error=google_oauth_failed")
        : sendRedirect(event, "/settings?autherror=Google link attempt expired, please try again");
    }

    deleteCookie(event, "google_signin_state", { path: "/" });

    const loginOutcome = await userService.findOrCreateGoogleUser(
      identity,
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      process.env.SIGNUPS_ENABLED === "true",
    );

    if (loginOutcome.Status === "signups_disabled") {
      return sendRedirect(event, "/login?error=Not accepting signups right now.");
    }

    if (loginOutcome.Status === "identity_conflict") {
      return sendRedirect(event, "/login?error=google_oauth_failed");
    }

    await setUserSession(
      event,
      {
        user: {
          id: loginOutcome.UserId,
          email: loginOutcome.Email,
          username: loginOutcome.Username,
          emailVerified: loginOutcome.EmailVerified,
        },
        secure: {
          userId: loginOutcome.UserId,
        },
        loggedInAt: new Date(),
        loggedIn: true,
      },
      {
        maxAge: 60 * 60 * 24 * 100,
      },
    );

    return sendRedirect(event, "/dashboard");
  },

  async onError(event, error) {
    deleteCookie(event, "google_link_state", { path: "/" });
    deleteCookie(event, "google_link_user", { path: "/" });
    deleteCookie(event, "google_signin_state", { path: "/" });
    console.error("Google OAuth error:", error);
    return sendRedirect(event, "/login?error=google_oauth_failed");
  },
});
