import { expect, test } from "./support/fixtures";

// The request body cap (server/middleware/00.bodyLimit.ts) on the built
// server: an oversized body is refused before any route reads it, including
// the unauthenticated sign-in routes, while ordinary requests are untouched.
test.describe("request body limit", () => {
	test("an oversized body to a sign-in route is refused with 413", async ({ request }) => {
		const response = await request.post("/api/auth/login", {
			headers: { "content-type": "application/json" },
			data: JSON.stringify({ email: "a@example.com", password: "x".repeat(2 * 1024 * 1024) }),
		});

		expect(response.status()).toBe(413);
	});

	test("an ordinary sign-in body still reaches the route", async ({ request }) => {
		const response = await request.post("/api/auth/login", {
			data: { email: `nobody-${Date.now()}@example.com`, password: "wrong-password" },
		});

		expect(response.status()).toBe(200);
		expect((await response.json()).Success).toBe(false);
	});
});
