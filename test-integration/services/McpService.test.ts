import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createFlow, createGoal, createTag, createUser } from "../helpers/factories";

/** What an assistant can do through `/mcp`, over the real services and database. */

const ZONE = "America/New_York";
const at = (text: string) => DateTime.fromISO(text, { zone: ZONE }).toSeconds();
const now = () => Math.floor(Date.now() / 1000);
const local = (seconds: number) => DateTime.fromSeconds(seconds, { zone: ZONE }).toFormat("yyyy-MM-dd'T'HH:mm:ss");
const mcp = () => resolve("mcpService");

async function account() {
	const user = await createUser({ timezone: ZONE });
	const work = await createBucket(user.id, { name: "Work", code: "WRK" });
	const read = await createBucket(user.id, { name: "Reading", code: "READ" });
	return { id: user.id, work, read };
}

describe("the timer", () => {
	it("starts by code or name, switches, and stops into an entry", async () => {
		const { id } = await account();
		expect(await mcp().getTimer(id)).toMatchObject({ running: false, timer: null, timeZone: ZONE });

		const started = await mcp().startTimer(id, { bucket: "wrk", description: "Plan", startedAt: local(now() - 7200) });
		expect(started).toMatchObject({ running: true, timer: { bucket: "WRK", description: "Plan", duration: "2h" } });

		const switched = await mcp().startTimer(id, { bucket: "Reading", startedAt: local(now() - 3600) });
		expect(switched.note).toContain("WRK");

		const { logged } = await mcp().stopTimer(id);
		expect(logged).toMatchObject({ bucket: "READ", duration: "1h" });
		await expect(mcp().stopTimer(id)).rejects.toThrow("No timer is running");
	});

	it("does not cut a timer in two when the same start is repeated", async () => {
		const { id, work } = await account();
		await createFlow(id, { bucketId: work, startTime: now() - 600, description: "Plan" });
		const again = await mcp().startTimer(id, { bucket: "WRK", description: "Plan" });
		expect(again.note).toContain("already running");
		expect(again.timer!.duration).toBe("10m");
	});

	it("says what is wrong with a time", async () => {
		const { id, work } = await account();
		await createFlow(id, { bucketId: work, startTime: now() - 600 });
		await expect(mcp().startTimer(id, { bucket: "READ", startedAt: local(now() + 600) })).rejects.toThrow("future");
		await expect(mcp().startTimer(id, { bucket: "READ", startedAt: local(now() - 1200) })).rejects.toThrow("has to start after");
		await expect(mcp().stopTimer(id, local(now() - 1200))).rejects.toThrow("has to stop after");
		await expect(mcp().stopTimer(id, "9am")).rejects.toThrow("must be a date and time");
		await expect(mcp().stopTimer(id, "2026-02-30T09:00")).rejects.toThrow("not a real date");
	});
});

describe("entries", () => {
	it("reads a plain time on the account's clock, and one with an offset as it is", async () => {
		const { id } = await account();
		await createTag(id, { name: "Deep work", code: "DEEP" });
		const entry = await mcp().addEntry(id, { bucket: "WRK", start: "2026-01-15T09:00", end: "2026-01-15T10:30", tags: ["deep work"] });
		expect(entry).toMatchObject({ start: "2026-01-15T09:00:00-05:00", duration: "1h 30m", minutes: 90, tags: ["DEEP"] });

		const summer = await mcp().addEntry(id, { bucket: "WRK", start: "2026-07-15T13:00Z", end: "2026-07-15T14:00Z" });
		expect(summer.start).toBe("2026-07-15T09:00:00-04:00");
	});

	it("returns the entry that is there when one is added twice", async () => {
		const { id } = await account();
		const input = { bucket: "WRK", start: "2026-01-15T09:00", end: "2026-01-15T10:00" };
		const first = await mcp().addEntry(id, input);
		expect((await mcp().addEntry(id, input)).id).toBe(first.id);

		// Also one that has not ended yet, such as a meeting under way.
		const now = Date.now();
		const underWay = { bucket: "WRK", start: new Date(now - 600_000).toISOString(), end: new Date(now + 3_600_000).toISOString(), tags: [] };
		const planned = await mcp().addEntry(id, underWay);
		expect((await mcp().addEntry(id, underWay)).id).toBe(planned.id);
		expect((await mcp().addEntry(id, { ...underWay, description: "Another" })).id).not.toBe(planned.id);
	});

	it("searches whole days on the account's clock, newest first, and totals what it cuts off", async () => {
		const { id, work, read } = await account();
		await createEntry(id, { bucketId: work, startTime: at("2026-01-14T22:00"), endTime: at("2026-01-14T23:00") });
		await createEntry(id, { bucketId: work, startTime: at("2026-01-15T09:00"), endTime: at("2026-01-15T10:00"), description: "Report" });
		await createEntry(id, { bucketId: read, startTime: at("2026-01-15T22:00"), endTime: at("2026-01-15T23:30") });

		const day = await mcp().searchEntries(id, { startDate: "2026-01-15", endDate: "2026-01-15", limit: 1 });
		expect(day).toMatchObject({ matchCount: 2, totalDuration: "2h 30m", truncated: true, entries: [{ bucket: "READ" }] });

		const work15 = await mcp().searchEntries(id, { startDate: "2026-01-15", endDate: "2026-01-15", buckets: ["WRK"], text: "rep" });
		expect(work15.entries.map((entry) => entry.description)).toEqual(["Report"]);

		expect(await mcp().getTimeByBucket(id, "2026-01-14", "2026-01-15")).toMatchObject({
			totalDuration: "3h 30m",
			buckets: [{ bucket: "WRK", minutes: 120, percent: 57.1 }, { bucket: "READ", minutes: 90, percent: 42.9 }],
		});
	});

	it("refuses a range that is backwards, too long, or not dates", async () => {
		const { id } = await account();
		await expect(mcp().getTimeByBucket(id, "2026-01-15", "2026-01-14")).rejects.toThrow("must not be after");
		await expect(mcp().getTimeByBucket(id, "2024-01-01", "2026-01-01")).rejects.toThrow("366 days");
		await expect(mcp().searchEntries(id, { startDate: "yesterday", endDate: "today" })).rejects.toThrow("must be dates");
	});
});

describe("naming things", () => {
	it("lists the choices for a bucket it does not know, and never another account's", async () => {
		const { id } = await account();
		const other = await createUser();
		const foreign = await createBucket(other.id, { name: "Secret", code: "SEC" });
		await expect(mcp().startTimer(id, { bucket: "SEC" })).rejects.toThrow("WRK (Work)");
		await expect(mcp().editBucket(id, `id:${foreign}`, { name: "Mine" })).rejects.toThrow("There is no bucket");
	});

	it("asks which one when two share a code", async () => {
		const { id, work } = await account();
		await createBucket(id, { name: "Workshop", code: "WRK" });
		await expect(mcp().startTimer(id, { bucket: "WRK" })).rejects.toThrow("More than one bucket");
		expect((await mcp().startTimer(id, { bucket: `id:${work}` })).timer!.bucketName).toBe("Work");
	});
});

describe("buckets, tags and goals", () => {
	it("creates and edits a bucket and a tag, changing only what was named", async () => {
		const { id } = await account();
		const bucket = await mcp().createBucket(id, { name: "Exercise", code: "exr" });
		expect(bucket).toMatchObject({ code: "EXR", color: expect.stringMatching(/^#[0-9a-f]{6}$/i) });
		expect(await mcp().editBucket(id, "EXR", { name: "Sport" })).toEqual({ ...bucket, name: "Sport" });

		const tag = await mcp().createTag(id, { name: "Home", code: "HOM", color: "#123456" });
		expect(await mcp().editTag(id, "Home", { code: "HME" })).toEqual({ ...tag, code: "HME" });
	});

	it("refuses a code that is taken or malformed, and an edit that changes nothing", async () => {
		const { id } = await account();
		await expect(mcp().createBucket(id, { name: "Work again", code: "wrk" })).rejects.toThrow("already belongs");
		await expect(mcp().editBucket(id, "READ", { code: "WRK" })).rejects.toThrow("already belongs");
		await expect(mcp().createBucket(id, { name: "Odd", code: "A-B" })).rejects.toThrow("3 or 4 letters");
		await expect(mcp().editBucket(id, "READ", {})).rejects.toThrow("Say what to change");
	});

	it("creates a goal and reports today's progress on it", async () => {
		const { id, work } = await account();
		const goal = await mcp().createGoal(id, { name: "Focus", code: "FOC", buckets: ["Work"], targets: [{ days: "all_days", minMinutes: 90 }] });
		expect(goal).toMatchObject({ buckets: ["WRK"], weight: 1, favorite: false, targets: [{ days: "all_days", minMinutes: 90, maxMinutes: null }] });

		await createFlow(id, { bucketId: work, startTime: now() });
		expect((await mcp().getGoalProgress(id)).goals).toMatchObject([{ code: "FOC", status: "incomplete", minMinutes: 90 }]);
	});

	it("does not call a goal complete on a day it has no target", async () => {
		const { id } = await account();
		const today = DateTime.now().setZone(ZONE).weekday;
		await mcp().createGoal(id, { name: "Garden", code: "GDN", buckets: ["WRK"], targets: [{ days: today >= 6 ? "weekdays" : "weekends", minMinutes: 30 }] });
		expect((await mcp().getGoalProgress(id)).goals).toMatchObject([{ code: "GDN", status: "no_target_today" }]);
	});

	it("keeps what a goal edit leaves out, to the second and with a deleted bucket", async () => {
		const { id, work, read } = await account();
		await createGoal(id, { bucketIds: [work, read], code: "FOC", name: "Focus", weight: "2.5", favorite: true, ranges: [{ minimum: 3601, maximum: 7207 }] });
		await resolve("bucketService").deleteBucket(read, id);

		const edited = await mcp().editGoal(id, "FOC", { name: "Deep focus" });
		expect(edited).toMatchObject({ name: "Deep focus", code: "FOC", weight: 2.5, favorite: true });
		expect(edited.buckets.sort()).toEqual(["READ", "WRK"]);
		expect(await resolve("goalService").getGoalRanges(edited.id, id)).toMatchObject([{ Minimum: 3601, Maximum: 7207 }]);
		expect(await mcp().listGoals(id)).toHaveLength(1);
	});

	it("passes on why a goal was refused", async () => {
		const { id } = await account();
		await expect(mcp().createGoal(id, { name: "Odd", code: "ODD", buckets: ["WRK"], targets: [{ days: "monday", minMinutes: 60, maxMinutes: 30 }] }))
			.rejects.toThrow("Minimum must not exceed maximum");
	});
});
