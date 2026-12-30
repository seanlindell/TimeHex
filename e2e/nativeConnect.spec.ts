import { createHash, randomBytes } from "node:crypto";
import { expect, test } from "./support/fixtures";

for (const platform of ["android", "ios"]) {
	test(`only the fixed ${platform} callback gets the approved code @mobile`, async ({ page, nav }) => {
		const codeVerifier = randomBytes(32).toString("base64url");
		const challenge = createHash("sha256").update(codeVerifier).digest("base64url");
		const state = randomBytes(32).toString("base64url");
		await nav.open(`/connect?native=${platform}&challenge=${challenge}&state=${state}&redirect_uri=https://example.org&client=Other`);
		await expect(page.getByText(platform === "android" ? "TimeHex for Android" : "TimeHex for iOS", { exact: true })).toBeVisible();
		await page.getByRole("button", { name: "Connect", exact: true }).click();
		const link = page.getByRole("link", { name: "Return to TimeHex" });
		await expect(link).toBeVisible();
		const address = await link.getAttribute("href");
		const code = new URL(address!).searchParams.get("code");
		expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(address).toBe(platform === "android"
			? `intent://connect?code=${code}&state=${state}#Intent;scheme=net.timehex.app;package=net.timehex.app;end`
			: `net.timehex.app://connect?code=${code}&state=${state}`);
		expect(page.url()).not.toContain(code);
		const result = await page.request.post("/api/auth/clienttoken", { data: { code, codeVerifier } });
		expect(await result.json()).toMatchObject({ Success: true, ResponseObject: { Key: expect.any(String) } });
	});
}

test("ambiguous native destinations cannot be approved", async ({ nav, page }) => {
	await nav.open(`/connect?native=android&native=ios&challenge=${"a".repeat(43)}&state=${"b".repeat(43)}`);
	await expect(page.getByText("This link is incomplete")).toBeVisible();
});
