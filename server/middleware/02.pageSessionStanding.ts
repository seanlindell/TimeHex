import { defineEventHandler } from "h3";
import { initPageSessionStandingCache } from "~/utils/authorizeRequest";
import { normalizeRequestPath } from "../utils/requestSecurity";

const NON_PAGE_PREFIX = /^\/(?:api|mcp|oauth)(?:\/|$)/;

/**
 * Memoizes `getSessionStanding` within one read-only SSR page load so the
 * layout and page's internal sub-requests share a single `users` lookup.
 * Skips `/api`, `/mcp` and `/oauth` (direct API calls check standing once, and
 * some OAuth GETs mutate account state), never overwrites an inherited store,
 * and never applies to mutating HTTP methods.
 */
export default defineEventHandler((event) => {
	const path = normalizeRequestPath(event.path, useRuntimeConfig(event).app.baseURL);
	if (NON_PAGE_PREFIX.test(path)) return;
	initPageSessionStandingCache(event);
});
