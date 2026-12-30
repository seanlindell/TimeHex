import { describe, expect, it } from "vitest";
import { mainNavigation } from "~/utils/navigation";

describe("mainNavigation", () => {
	it("lists buckets before the goals that are built on them", () => {
		expect(mainNavigation("2026-12-29").categorize.map((item) => item.label)).toEqual(["Buckets", "Goals", "Tags"]);
	});
});
