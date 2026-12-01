import type { UserTimezoneView } from "../shared/types/view/UserTimezoneView";
import type { IActionResult } from "../shared/types/view/interfaces/IActionResult";
import { uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

test.use({ storageState: { cookies: [], origins: [] } });

test("USE-3: signup and timezone update accept modern and legacy IANA names", async ({ request }) => {
	const suffix = uniqueSuffix();
	const signup = {
		username: `Timezone ${suffix}`,
		email: `timezone-${suffix}@e2e.test`,
		password: `timezone-password-${suffix}`,
		retypePassword: `timezone-password-${suffix}`,
	};
	const unknown = await request.post("/api/auth/signup", { data: { ...signup, timezone: "Mars/Olympus" } });
	expect(await unknown.json()).toMatchObject({ Success: false, Message: expect.stringContaining("Unrecognized timezone") });

	const registered = await request.post("/api/auth/signup", { data: { ...signup, timezone: "Asia/Kolkata" } });
	expect(await registered.json()).toMatchObject({ Success: true });
	const saved = await request.get("/api/user/timezone");
	expect((await saved.json() as UserTimezoneView).TimezoneName).toBe("Asia/Kolkata");

	for (const timezoneName of ["Asia/Calcutta", "Asia/Kolkata", "Europe/Kyiv"]) {
		const response = await request.post("/api/user/timezone", { data: { timezoneName } });
		const result = await response.json() as IActionResult<null>;
		expect(result.Success, result.Message ?? undefined).toBe(true);
	}
});
