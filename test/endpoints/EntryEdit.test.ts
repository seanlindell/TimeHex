import { beforeEach, describe, expect, it, vi } from "vitest";

// POST /api/entry/edit (#292). The `expected*` fields carry what a client read
// for the fields it changes, so an edit cannot undo another device's change;
// a client that sends none (the iOS app as shipped) keeps last-write-wins.

const readBody = vi.fn();
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineRouteMeta", () => undefined);
vi.stubGlobal("readBody", readBody);
vi.mock("~/utils/authorizeRequest", () => ({ default: vi.fn().mockResolvedValue({ id: 7 }) }));

const editHandler = (await import("~~/server/api/entry/edit.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string; ResponseObject: null }>;

describe("POST /api/entry/edit", () => {
	let editEntry: ReturnType<typeof vi.fn>;
	const event = () => ({ context: { container: { resolve: () => ({ editEntry }) } } });

	beforeEach(() => {
		vi.clearAllMocks();
		editEntry = vi.fn().mockResolvedValue({ success: true });
	});

	it("passes an edit without expected values through as before", async () => {
		readBody.mockResolvedValue({ id: 3, description: "note", newTags: [1, 2] });

		expect(await editHandler(event())).toMatchObject({ Success: true, Message: "Entry updated" });
		expect(editEntry).toHaveBeenCalledWith(7, expect.objectContaining({ id: 3, description: "note", newTags: [1, 2], expected: undefined }));
	});

	it("leaves the tags out when newTags is omitted", async () => {
		readBody.mockResolvedValue({ id: 3, description: "note" });

		await editHandler(event());
		expect(editEntry).toHaveBeenCalledWith(7, expect.objectContaining({ newTags: undefined }));
	});

	it("hands the expected values to the service", async () => {
		readBody.mockResolvedValue({
			id: 3,
			description: "note",
			expectedDescription: "",
			expectedTimeBucketId: 5,
			expectedStartTime: 100,
			expectedEndTime: 200,
			expectedTags: [4],
		});

		await editHandler(event());
		expect(editEntry).toHaveBeenCalledWith(7, expect.objectContaining({
			expected: { description: "", timeBucketId: 5, startTime: 100, endTime: 200, tagIds: [4] },
		}));
	});

	it("says to reload when the entry was changed elsewhere", async () => {
		editEntry.mockResolvedValue({ success: false, reason: "conflict" });
		readBody.mockResolvedValue({ id: 3, description: "note", expectedDescription: "" });

		const result = await editHandler(event());
		expect(result.Success).toBe(false);
		expect(result.Message).toContain("changed on another device");
	});

	it.each([
		["a non-integer expected bucket", { expectedTimeBucketId: "5" }],
		["a non-list of expected tags", { expectedTags: "4" }],
		["a numeric expected description", { expectedDescription: 4 }],
		["a non-list of new tags", { newTags: 4 }],
	])("refuses %s without calling the service", async (_name, fields) => {
		readBody.mockResolvedValue({ id: 3, description: "note", ...fields });

		expect(await editHandler(event())).toMatchObject({ Success: false, Message: "Could not update entry" });
		expect(editEntry).not.toHaveBeenCalled();
	});
});
