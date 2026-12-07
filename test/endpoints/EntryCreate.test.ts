import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_ENTRY_DURATION_SECONDS, MAX_ENTRY_END_AHEAD_SECONDS } from "~~/shared/utils/entryBounds";

// POST /api/entry/create. A refusal for the entry bounds names the bound, so
// a client that shows `Message` (the iOS app does) can say what to change.

const readBody = vi.fn();
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineRouteMeta", () => undefined);
vi.stubGlobal("readBody", readBody);
vi.mock("~/utils/authorizeRequest", () => ({ default: vi.fn().mockResolvedValue({ id: 7 }) }));

const createHandler = (await import("~~/server/api/entry/create.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string; ResponseObject: number | null }>;

describe("POST /api/entry/create", () => {
	let createEntry: ReturnType<typeof vi.fn>;
	const event = () => ({ context: { container: { resolve: () => ({ createEntry }) } } });
	const now = Math.floor(Date.now() / 1000);

	beforeEach(() => {
		vi.clearAllMocks();
		createEntry = vi.fn().mockResolvedValue(42);
	});

	it("creates an entry inside the bounds", async () => {
		readBody.mockResolvedValue({ timeBucketId: 3, startTime: now - 3600, endTime: now, newTags: [] });
		const result = await createHandler(event());
		expect(result).toMatchObject({ Success: true, ResponseObject: 42 });
		expect(createEntry).toHaveBeenCalledWith(7, expect.objectContaining({ startTime: now - 3600, endTime: now }));
	});

	it.each([
		["before 2000", 900_000_000, 900_003_600, "Entries cannot start before the year 2000"],
		["more than 7 days ahead", now, now + MAX_ENTRY_END_AHEAD_SECONDS + 3600, "Entries cannot end more than 7 days from now"],
		["longer than 31 days", now - MAX_ENTRY_DURATION_SECONDS - 60, now, "31 days"],
		["backwards", now, now - 60, "Start time must be before end time"],
	])("names the bound an entry %s breaks, without calling the service", async (_name, startTime, endTime, message) => {
		readBody.mockResolvedValue({ timeBucketId: 3, startTime, endTime, newTags: [] });
		const result = await createHandler(event());
		expect(result.Success).toBe(false);
		expect(result.Message).toContain(message);
		expect(createEntry).not.toHaveBeenCalled();
	});

	it("keeps the generic refusal for one the service turns down", async () => {
		createEntry.mockResolvedValue(null);
		readBody.mockResolvedValue({ timeBucketId: 3, startTime: now - 3600, endTime: now, newTags: [] });
		const result = await createHandler(event());
		expect(result).toMatchObject({ Success: false, Message: "Could not create entry" });
	});

	it("refuses a Quick Entry in the future and accepts the same times for manual entry", async () => {
		const future = { timeBucketId: 3, startTime: now, endTime: now + 120 };
		readBody.mockResolvedValue({ ...future, quickEntry: true });
		expect(await createHandler(event())).toMatchObject({ Success: false, Message: expect.stringContaining("future") });
		expect(createEntry).not.toHaveBeenCalled();

		readBody.mockResolvedValue(future);
		expect(await createHandler(event())).toMatchObject({ Success: true, ResponseObject: 42 });
	});
});
