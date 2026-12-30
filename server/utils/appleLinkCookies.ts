import type { H3Event } from "h3";
import type { AppleWebOAuthConfig } from "~~/app/utils/server/services/interfaces/IAppleAuthService";
import { withServerBaseUrl } from "~~/server/utils/appBaseUrl";
import { resolveIANATimezone } from "~~/shared/utils/timezoneNames";
import { resolveEffectiveSessionSecret } from "./sessionSecret";

// The two fixed-name cookies of the web Sign in with Apple flows, in one place
// so every set and delete uses identical attributes (a delete whose path or
// SameSite differs from the set does not clear the cookie in every browser):
//
// 1. `apple_oauth_flow` — single short-lived signed JWT issued directly by
//    `/api/auth/applestart` (10m, intent=signin + optional timezone) or
//    `/api/auth/applelink` (5m, intent=link + userId + sessionKey) right before
//    redirecting straight to Apple. Carries the random OAuth `state`, so only
//    the newest attempt in a browser can complete (a new start replaces this
//    cookie; abandoned starts never grow the Cookie header; a stale callback
//    from an older attempt fails cleanly without clearing the newer cookie).
//    SameSite=None because Apple's callback is a cross-site form_post.
// 2. `apple_link_pending` — two-minute SameSite=Lax cookie set by the callback
//    with the verified Apple identity, account id, attempt `state`, and
//    initiating sign-in `sessionKey`, and Apple's refresh token (encrypted),
//    read by `/api/auth/applelinkfinish?state=...`.
//    Because that request is a top-level GET in the same browser, the session
//    cookie arrives with it: the link commits only when the live browser
//    session still belongs to the same account AND same sign-in session, and
//    when the finish query `state` matches the pending token (SEC2-1).

export const APPLE_FLOW_COOKIE = "apple_oauth_flow";
export const APPLE_LINK_MAX_AGE_SECONDS = 60 * 5;
export const APPLE_SIGNIN_MAX_AGE_SECONDS = 60 * 10;
export const APPLE_FLOW_COOKIE_OPTIONS = {
	httpOnly: true,
	secure: true,
	sameSite: "none",
	path: "/api/auth/appleweb",
} as const;

export const APPLE_LINK_PENDING_COOKIE = "apple_link_pending";
export const APPLE_LINK_PENDING_MAX_AGE_SECONDS = 60 * 2;
export const APPLE_LINK_FINISH_PATH = "/api/auth/applelinkfinish";
export const APPLE_LINK_PENDING_COOKIE_OPTIONS = {
	httpOnly: true,
	secure: true,
	sameSite: "lax",
	path: APPLE_LINK_FINISH_PATH,
} as const;

export function appleFlowCookieOptions(event?: H3Event) {
	return {
		...APPLE_FLOW_COOKIE_OPTIONS,
		path: withServerBaseUrl(event, APPLE_FLOW_COOKIE_OPTIONS.path),
	};
}

export function appleLinkPendingCookieOptions(event?: H3Event) {
	return {
		...APPLE_LINK_PENDING_COOKIE_OPTIONS,
		path: withServerBaseUrl(event, APPLE_LINK_PENDING_COOKIE_OPTIONS.path),
	};
}

const APPLE_AUTHORIZATION_URL = "https://appleid.apple.com/auth/authorize";
const RESERVED_AUTHORIZATION_PARAMS = new Set([
	"response_type",
	"response_mode",
	"client_id",
	"redirect_uri",
	"scope",
	"state",
]);

type RawAppleRuntimeConfig = {
	teamId?: string;
	keyId?: string;
	privateKey?: string;
	clientId?: string;
	redirectURL?: string;
	authorizationURL?: string;
	tokenURL?: string;
	authorizationParams?: Record<string, unknown>;
	scope?: string | string[];
};

/**
 * Reads the effective session signing secret (env var matching Nitro's prefix
 * when set, else `runtimeConfig.session.password`), matching `nuxt-auth-utils`
 * and `server/plugins/00.0.sessionSecret.ts`.
 */
export function getAppleSigningSecret(event: H3Event): string | null {
	const runtimeConfig = useRuntimeConfig(event);
	return resolveEffectiveSessionSecret(
		process.env,
		runtimeConfig.nitro?.envPrefix,
		runtimeConfig.session?.password,
	);
}

/**
 * Derives a per-sign-in binding key from the live browser session (`session.id`
 * and/or `session.signedInAt`), so a link started before sign-out cannot finish
 * in a later sign-in to the same account.
 */
export function getSessionBindingKey(session: { id?: unknown; signedInAt?: unknown }): string | null {
	const parts: string[] = [];
	if (typeof session.id === "string" && session.id.length > 0) {
		parts.push(`id:${session.id}`);
	}
	if (typeof session.signedInAt === "number" && Number.isFinite(session.signedInAt)) {
		parts.push(`at:${session.signedInAt}`);
	} else if (typeof session.signedInAt === "string" && session.signedInAt.length > 0) {
		parts.push(`at:${session.signedInAt}`);
	}
	return parts.length > 0 ? parts.join("|") : null;
}

/** Reads and validates the optional `?timezone=` query parameter for signup. */
export function extractValidSignupTimezone(event: H3Event): string | null {
	const value = getQuery(event).timezone;
	const timezone = typeof value === "string" ? value.trim() : "";
	if (timezone.length === 0 || timezone.length > 100 || resolveIANATimezone(timezone) == null) {
		return null;
	}
	return timezone;
}

/**
 * Resolves the required Apple web OAuth configuration from runtime config,
 * defaulting `redirectURL` to `/api/auth/appleweb` on the current request's
 * origin when not explicitly configured. Returns null if incomplete.
 */
export function resolveAppleWebConfig(event: H3Event): (AppleWebOAuthConfig & {
	authorizationURL: string;
	authorizationParams?: Record<string, unknown>;
	scope: string;
}) | null {
	const raw = useRuntimeConfig(event).oauth?.apple as RawAppleRuntimeConfig | undefined;
	if (!raw?.teamId || !raw.keyId || !raw.privateKey || !raw.clientId) {
		return null;
	}
	const requestURL = getRequestURL(event);
	const redirectURL = raw.redirectURL || `${requestURL.protocol}//${requestURL.host}${withServerBaseUrl(event, "/api/auth/appleweb")}`;
	const scope = Array.isArray(raw.scope) ? raw.scope.join(" ") : raw.scope || "name email";
	return {
		teamId: raw.teamId,
		keyId: raw.keyId,
		privateKey: raw.privateKey,
		clientId: raw.clientId,
		redirectURL,
		tokenURL: raw.tokenURL,
		authorizationURL: raw.authorizationURL || APPLE_AUTHORIZATION_URL,
		authorizationParams: raw.authorizationParams,
		scope,
	};
}

/**
 * Builds the Apple authorization redirect URL, forwarding supported custom
 * `authorizationParams` while reserving the parameters required to validate
 * the callback flow.
 */
export function buildAppleAuthorizationUrl(
	config: NonNullable<ReturnType<typeof resolveAppleWebConfig>>,
	state: string,
): string {
	const authorizationURL = new URL(config.authorizationURL);
	if (config.authorizationParams && typeof config.authorizationParams === "object") {
		for (const [key, value] of Object.entries(config.authorizationParams)) {
			if (RESERVED_AUTHORIZATION_PARAMS.has(key) || value == null) continue;
			if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
				authorizationURL.searchParams.set(key, String(value));
			}
		}
	}
	authorizationURL.searchParams.set("response_type", "code");
	authorizationURL.searchParams.set("response_mode", "form_post");
	authorizationURL.searchParams.set("client_id", config.clientId);
	authorizationURL.searchParams.set("redirect_uri", config.redirectURL);
	authorizationURL.searchParams.set("scope", config.scope);
	authorizationURL.searchParams.set("state", state);
	return authorizationURL.toString();
}
