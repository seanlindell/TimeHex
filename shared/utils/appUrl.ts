/**
 * Normalizes a Nuxt `app.baseURL` value to a path beginning and ending with `/`
 * (for example `""` or `"/"` -> `"/"`, `"/timehex"` or `"/timehex/"` -> `"/timehex/"`).
 */
export function normalizeAppBaseUrl(baseUrl: unknown): string {
	if (typeof baseUrl !== "string") return "/";
	const trimmed = baseUrl.trim();
	if (trimmed === "" || trimmed === "/") return "/";
	const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
	const withoutTrailing = withLeading.replace(/\/+$/, "");
	return withoutTrailing === "" ? "/" : `${withoutTrailing}/`;
}

/**
 * Joins an app-relative path (such as `"/api/auth/googlestart"` or
 * `"/login?error=..."`) with the runtime `app.baseURL`.
 *
 * Absolute URLs (`http://…`, `https://…`) are returned unchanged.
 */
export function withAppBaseUrl(path: string, baseUrl: unknown): string {
	if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(path)) return path;
	const normalizedBase = normalizeAppBaseUrl(baseUrl);
	const relative = path.replace(/^\/+/, "");
	return `${normalizedBase}${relative}`;
}

/**
 * Returns the OpenAPI `servers` URL prefix for a non-root `app.baseURL`
 * (without a trailing slash, since every OpenAPI path starts with `/api/…`),
 * or `null` when mounted at the root `/`.
 */
export function openApiServerUrl(baseUrl: unknown): string | null {
	const normalized = normalizeAppBaseUrl(baseUrl);
	return normalized === "/" ? null : normalized.slice(0, -1);
}
