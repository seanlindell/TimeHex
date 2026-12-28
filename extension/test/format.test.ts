import { describe, expect, it } from "vitest";
import { describeTrigger, formatClock, formatDuration, type Names } from "../lib/format";
import { badgeText, textColorOn } from "../lib/badge";
import { bucketSecondsToday, todayIn } from "../lib/account";
import { definition, flow } from "./helpers";

const names: Names = { bucket: (id) => (id === 3 ? "Leisure" : `bucket #${id}`), tag: () => "Deep", goal: () => "Reading" };

describe("formatting", () => {
	it("formats clocks and durations", () => {
		expect(formatClock(59)).toBe("0:59");
		expect(formatClock(3909)).toBe("1:05:09");
		expect(formatDuration(0)).toBe("0m");
		expect(formatDuration(45 * 60)).toBe("45m");
		expect(formatDuration(2 * 3600 + 5 * 60)).toBe("2h 05m");
	});

	it("describes a trigger in one line", () => {
		const text = describeTrigger(definition({
			match: { include: [{ kind: "domain", value: "youtube.com" }, { kind: "wildcard", value: "*.twitch.tv/*" }] },
			conditions: {
				type: "group",
				match: "all",
				conditions: [
					{ type: "goalStatus", scope: "any", status: "incomplete" },
					{ type: "timeOfDay", from: "09:00", to: "17:00" },
				],
			},
			actions: [{ type: "startTimer", bucketId: 3 }, { type: "pause", continueMinutes: 5 }],
		}), names);
		expect(text).toBe(
			"When a tab opens youtube.com or *.twitch.tv/*, if (any goal is incomplete and between 09:00 and 17:00): start Leisure, then pause the page (5 min to continue)",
		);
	});
});

describe("the badge", () => {
	it("fits the code and picks readable text", () => {
		expect(badgeText("LEISURE")).toBe("LEIS");
		expect(badgeText(null)).toBe("");
		expect(textColorOn("#ffff00")).toBe("#000000");
		expect(textColorOn("#047857")).toBe("#ffffff");
		expect(textColorOn("not a colour")).toBe("#ffffff");
	});
});

describe("today in the account's timezone", () => {
	it("uses the account's zone, falling back to the browser's", () => {
		const instant = new Date("2026-12-24T03:00:00Z");
		expect(todayIn("America/Los_Angeles", instant)).toBe("2026-12-23");
		expect(todayIn("Asia/Tokyo", instant)).toBe("2026-12-24");
		expect(todayIn("Not/AZone", instant)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	it("adds the running timer's time since the day began to its bucket", () => {
		const totals = [{ TimeBucketId: 3, Name: null, Code: null, Color: null, TotalDuration: 600 }];
		const running = flow({ StartTime: 1000, TimeBucketId: 3 });
		expect(bucketSecondsToday(totals, running, 2000, 2600).get(3)).toBe(1200);
		expect(bucketSecondsToday(totals, flow({ StartTime: 2300 }), 2000, 2600).get(3)).toBe(900);
		expect(bucketSecondsToday(totals, flow({ IsRunning: false }), 2000, 2600).get(3)).toBe(600);
	});
});
