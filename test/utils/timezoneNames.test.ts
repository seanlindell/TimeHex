import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("timezone aliases", () => {
	it("keeps the iOS bundle copy identical to the shared table", () => {
		const canonical = readFileSync(new URL("../../shared/utils/timezoneAliases.json", import.meta.url), "utf8");
		const bundled = readFileSync(new URL("../../ios/TimeHex/Timezone/TimezoneAliases.json", import.meta.url), "utf8");

		expect(bundled).toBe(canonical);
	});
});
