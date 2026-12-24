import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("timezone aliases", () => {
	const canonical = readFileSync(
		new URL("../../shared/utils/timezoneAliases.json", import.meta.url),
		"utf8",
	);

	it("keeps the iOS bundle copy identical to the shared table", () => {
		const bundled = readFileSync(
			new URL(
				"../../ios/TimeHex/Timezone/TimezoneAliases.json",
				import.meta.url,
			),
			"utf8",
		);

		expect(bundled).toBe(canonical);
	});

	it("keeps the Android asset copy identical to the shared table", () => {
		const bundled = readFileSync(
			new URL(
				"../../android/app/src/main/assets/timezone_aliases.json",
				import.meta.url,
			),
			"utf8",
		);

		expect(bundled).toBe(canonical);
	});
});
