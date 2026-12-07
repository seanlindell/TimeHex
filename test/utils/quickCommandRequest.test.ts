import { expect, it } from "vitest";
import { quickCommandRequest } from "../../app/utils/quickCommandRequest";
import { parseQuickEntry } from "../../shared/utils/quickEntry/parseQuickEntry";

/** 2026-02-02T02:40:00Z: a plausible now, since entries before 2000 are refused. */
const NOW = 1_770_000_000;

it.each([
	["WRK 30m #FOC", "/api/entry/create", { startTime: NOW - 1800, endTime: NOW, quickEntry: true }],
	["start WRK #FOC", "/api/flow/new", { expectedStartTime: null }],
	["switch WRK #FOC", "/api/flow/split", { splitTimeAgo: 0, expectedStartTime: 1 }],
	["WRK 10m ago #FOC", "/api/flow/split", { splitTimeAgo: 600, expectedStartTime: 1 }],
])("maps %s to one existing endpoint", (text, path, times) => {
	const result = parseQuickEntry(text, {
		buckets: [{ Id: 1, Code: "WRK", Name: "Work" }],
		tags: [{ Id: 2, Code: "FOC", Name: "Focus" }],
		zone: "UTC",
		now: NOW,
		runningFlow: text.startsWith("start") ? null : { StartTime: 1 },
	});
	if (!result.Ok || result.Intent.Kind === "navigate")
		throw new Error("Invalid test command");
	expect(quickCommandRequest(result.Intent)).toEqual({
		path,
		body: { timeBucketId: 1, description: "", newTags: [2], ...times },
	});
});
it("stop names the timer it expects to stop", () =>
	expect(
		quickCommandRequest({ Kind: "stop", ExpectedStartTime: 1234 }),
	).toEqual({
		path: "/api/flow/stop",
		body: { expectedStartTime: 1234 },
	}));
