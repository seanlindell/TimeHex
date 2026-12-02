import {
	APPLE_FLOW_COOKIE,
	APPLE_FLOW_COOKIE_OPTIONS,
	APPLE_LINK_PENDING_COOKIE,
	APPLE_LINK_PENDING_COOKIE_OPTIONS,
} from "~~/server/utils/appleLinkCookies";

// Clear any in-flight web Apple OAuth cookies when a session is cleared
// (logout or account deletion), so an abandoned attempt started before sign-out
// cannot carry over into a subsequent visit in the same browser (SEC2-1).
export default defineNitroPlugin(() => {
	sessionHooks.hook("clear", (_session, event) => {
		deleteCookie(event, APPLE_FLOW_COOKIE, APPLE_FLOW_COOKIE_OPTIONS);
		deleteCookie(event, APPLE_LINK_PENDING_COOKIE, APPLE_LINK_PENDING_COOKIE_OPTIONS);
	});
});
