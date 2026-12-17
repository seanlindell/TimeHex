import { getSessionStanding } from "~/utils/authorizeRequest";

// The page asks `/api/_auth/session` who is signed in when it loads. The
// sealed cookie still names an account after that account was deleted or a
// password reset or change ended the session (#287), so without this check a
// browser would render as signed in and fail on its first request. Throwing
// here makes the client's `useUserSession()` read as signed out, and clearing
// the cookie sends it to the sign-in page. A suspension is not checked here:
// the account still exists and its owner is still signed in; every request
// they make answers 403 (`authorizeRequest`).
export default defineNitroPlugin(() => {
	sessionHooks.hook("fetch", async (session, event) => {
		if (session.user == null) return;
		const standing = await getSessionStanding(event, session);
		if (standing.Current) return;

		await clearUserSession(event);
		throw createError({
			statusCode: 401,
			statusMessage: "This session has ended. Please sign in again.",
			data: { code: standing.Code },
		});
	});
});
