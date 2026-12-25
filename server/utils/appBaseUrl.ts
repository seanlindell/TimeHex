import type { H3Event } from "h3";
import { normalizeAppBaseUrl, withAppBaseUrl } from "~~/shared/utils/appUrl";

/** Reads the runtime `app.baseURL` for this request, defaulting to `"/"`. */
export function getAppBaseUrl(event?: H3Event): string {
	const raw = typeof useRuntimeConfig === "function" ? useRuntimeConfig(event)?.app?.baseURL : undefined;
	return normalizeAppBaseUrl(raw);
}

/** Joins an app-relative path with the request's runtime `app.baseURL`. */
export function withServerBaseUrl(event: H3Event | undefined, path: string): string {
	return withAppBaseUrl(path, getAppBaseUrl(event));
}
