import { expect, test } from "./support/fixtures";
import { INTERNAL_ROUTE_PREFIXES } from "../server/utils/publicApiSpec";
import type { OpenApiDocument } from "../shared/types/openApi";

/**
 * The API documentation is generated from the routes' `defineRouteMeta`
 * (#217). Nitro's own spec is dev-only, so this is the check that the built
 * server serves the public one, that it keeps internal routes out, and that the
 * page renders from it.
 */
test.describe("the API documentation", () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test("the built server serves the public spec and nothing internal", async ({
		request,
	}) => {
		const response = await request.get("/openapi.json");
		expect(response.ok()).toBe(true);
		const spec = (await response.json()) as OpenApiDocument;

		const paths = Object.keys(spec.paths);
		expect(paths).toContain("/api/bucket/all");
		expect(paths).toContain("/api/bucket/{id}");
		expect(paths).toContain("/api/billing/subscription");
		for (const path of paths) {
			expect(INTERNAL_ROUTE_PREFIXES.some((prefix) => path.startsWith(prefix)), `${path} is internal`).toBe(false);
		}
		expect(spec.paths["/api/bucket/create"]?.post?.summary).toBe(
			"Create a bucket",
		);

		// Nitro's spec lists every handler; it must stay off in production.
		expect((await request.get("/_openapi.json")).status()).toBe(404);
	});

	test("documents the 204 no-content status returned for an unknown bucket (PLAT-5, API-3)", async ({
		request,
		account,
	}) => {
		const response = await request.get("/api/bucket/2147483647", {
			headers: { Authorization: account.apiKey },
		});
		expect(response.status()).toBe(204);

		const specResponse = await request.get("/openapi.json");
		expect(specResponse.ok()).toBe(true);
		const spec = (await specResponse.json()) as OpenApiDocument;
		const documentedResponses = spec.paths["/api/bucket/{id}"]?.get?.responses;

		expect(documentedResponses).toHaveProperty("204");
		expect(documentedResponses?.["204"]?.content).toBeUndefined();
	});

	test("the page lists every route of the spec @mobile", async ({
		page,
		nav,
		request,
	}) => {
		const spec = (await (
			await request.get("/openapi.json")
		).json()) as OpenApiDocument;
		const operations = Object.values(spec.paths).reduce(
			(count, methods) => count + Object.keys(methods).length,
			0,
		);

		await nav.open("/apidocumentation");
		await expect(page.getByRole("heading", { level: 3 })).toHaveCount(
			operations,
		);
		await expect(
			page.getByRole("heading", { level: 3, name: /^POST \/api\/flow\/new/ }),
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: "Goal Overrides" }),
		).toBeVisible();
		await expect(page.getByRole("term").first()).toContainText(`Version ${spec.info.version}`);
	});
});
