import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeAppBaseUrl, openApiServerUrl, withAppBaseUrl } from "~~/shared/utils/appUrl";
import { previewEnvironment } from "~~/scripts/preview.mjs";

describe("appUrl helpers (PLAT-3)", () => {
	it("normalizes empty, root, and subpath baseURL values", () => {
		expect(normalizeAppBaseUrl(undefined)).toBe("/");
		expect(normalizeAppBaseUrl("")).toBe("/");
		expect(normalizeAppBaseUrl("/")).toBe("/");
		expect(normalizeAppBaseUrl("/timehex")).toBe("/timehex/");
		expect(normalizeAppBaseUrl("/timehex/")).toBe("/timehex/");
		expect(normalizeAppBaseUrl("timehex")).toBe("/timehex/");
		expect(normalizeAppBaseUrl("/nested/app///")).toBe("/nested/app/");
	});

	it("joins app-relative paths with the runtime baseURL and leaves absolute URLs untouched", () => {
		expect(withAppBaseUrl("/api/auth/googlestart", "/")).toBe("/api/auth/googlestart");
		expect(withAppBaseUrl("/api/auth/googlestart", "/timehex/")).toBe("/timehex/api/auth/googlestart");
		expect(withAppBaseUrl("/login?error=apple_oauth_failed", "/timehex")).toBe("/timehex/login?error=apple_oauth_failed");
		expect(withAppBaseUrl("/openapi.json", "/timehex/")).toBe("/timehex/openapi.json");
		expect(withAppBaseUrl("https://appleid.apple.com/auth/authorize", "/timehex/")).toBe(
			"https://appleid.apple.com/auth/authorize",
		);
	});

	it("emits an OpenAPI server URL only for non-root base paths", () => {
		expect(openApiServerUrl("/")).toBeNull();
		expect(openApiServerUrl(undefined)).toBeNull();
		expect(openApiServerUrl("/timehex/")).toBe("/timehex");
		expect(openApiServerUrl("/nested/app")).toBe("/nested/app");
	});
});

describe("previewEnvironment (PLAT-1)", () => {
	it("points NUXT_LAYERBASE_MIGRATIONS_FOLDER at the checkout drizzle directory when unset", () => {
		const env = previewEnvironment({ PATH: "/usr/bin" }, "/srv/timehex");
		expect(env.NUXT_LAYERBASE_MIGRATIONS_FOLDER).toBe(resolve("/srv/timehex", "drizzle"));
	});

	it("preserves an explicit NUXT_LAYERBASE_MIGRATIONS_FOLDER override", () => {
		const env = previewEnvironment(
			{ NUXT_LAYERBASE_MIGRATIONS_FOLDER: "/custom/migrations" },
			"/srv/timehex",
		);
		expect(env.NUXT_LAYERBASE_MIGRATIONS_FOLDER).toBe("/custom/migrations");
	});
});
