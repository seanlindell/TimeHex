import { API_VERSION, MINIMUM_CLIENT_API_VERSION } from "../shared/api/changelog";
import { expect, test } from "./support/fixtures";

// Exercise the real production build and its boot-time migration state without
// a session or API key. Unit tests cannot prove Nitro shares that module state
// between the migration plugin and the repository used by the health route.
test.use({ storageState: { cookies: [], origins: [] } });

test("health reports ready after boot without authentication", async ({ request }) => {
	const response = await request.get("/api/health");

	expect(response.status()).toBe(200);
	expect(await response.json()).toEqual({ Status: "ok" });
	expect(response.headers()["cache-control"]).toBe("no-store");
});

test("the API version is public", async ({ request }) => {
	const response = await request.get("/api/version");

	expect(response.status()).toBe(200);
	expect(await response.json()).toEqual({
		ApiVersion: API_VERSION,
		MinimumClientApiVersion: MINIMUM_CLIENT_API_VERSION,
	});
	expect(response.headers()["cache-control"]).toBe("no-store");
});
