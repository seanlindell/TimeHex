import { describe, expect, it } from "vitest";
import { changedCatalogFields } from "~/utils/changedCatalogFields";

// The bucket and tag forms send only what the user changed, so an edit cannot
// undo another device's change to a field this form never touched (#292).
describe("changedCatalogFields", () => {
	const opened = { name: "Work", code: "WRK", color: "#00ff00" };

	it("sends only the changed field", () => {
		expect(changedCatalogFields({ ...opened, name: "Deep work" }, opened)).toEqual({ name: "Deep work" });
	});

	it("sends nothing when nothing changed", () => {
		expect(changedCatalogFields({ ...opened }, opened)).toEqual({});
	});

	it("sends everything when there is nothing to compare against", () => {
		expect(changedCatalogFields(opened, null)).toEqual(opened);
	});
});
