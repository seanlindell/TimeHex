import { accountNow, accountTime, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

/**
 * The "Entry Day Ownership" setting decides which day an entry crossing
 * midnight counts towards on every screen, not only the today list
 * (hackathon 2026-11-30, USE-1 from the simulated-usage lens).
 */
const modes = [
	// [setting, seconds yesterday, seconds today, rendered end on yesterday's list]
	["start_time", 7200, 0, /1:00\sAM/],
	["split_time", 3600, 3600, /12:00\sAM/],
] as const;

test.describe("entry day ownership", () => {
	for (const [fillType, yesterdaySeconds, todaySeconds, renderedEnd] of modes) {
		test(`USE-1: ${fillType} decides the day in the today list, Day Summary, Goal Progress and the rendered day list`, async ({ request, api, nav, page }) => {
			const bucket = await api.createBucket({ name: `Own ${uniqueSuffix()}` });
			const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 7200, name: `OwnGoal ${uniqueSuffix()}` });
			const description = `Midnight crossing ${uniqueSuffix()}`;

			// 2-hour entry crossing midnight into today (23:00 yesterday -> 01:00 today).
			await api.createEntry({ bucketId: bucket.Id, startTime: accountTime(1, 23, 0), endTime: accountTime(0, 1, 0), description });

			const settings = (await (await request.get("/api/user/settings")).json()) as {
				Username: string;
				Email: string;
				TimezoneId: number;
				DayCompletionStyle: string;
				ForgottenTimerHours: number;
			};
			const save = (entryFillType: string) => request.post("/api/user/settings", {
				data: {
					username: settings.Username,
					email: settings.Email,
					timeZoneId: settings.TimezoneId,
					entryFillType,
					dayCompletionStyle: settings.DayCompletionStyle,
					forgottenTimerHours: settings.ForgottenTimerHours,
				},
			});
			expect((await save(fillType)).ok()).toBe(true);

			try {
				const today = accountNow();
				const yesterday = today.minus({ days: 1 });
				const composite = async (date: string) => (await (await request.get(`/api/composite/day?date=${date}`)).json()) as {
					entries: { time_bucket_id: number; owned_start_time: number; owned_end_time: number }[];
					goalStatuses: { goalId: number; duration: number }[];
				};
				const goalSeconds = async (date: string) => (await composite(date)).goalStatuses.find((status) => status.goalId === goal.Id)?.duration;
				const entrySeconds = async (date: string) => (await composite(date)).entries
					.filter((entry) => entry.time_bucket_id === bucket.Id)
					.reduce((sum, entry) => sum + entry.owned_end_time - entry.owned_start_time, 0);

				const todayList = (await (await request.get("/api/entry/today")).json()) as { TimeBucketId: number; OwnedStartTime: number; OwnedEndTime: number }[];
				expect(todayList.filter((entry) => entry.TimeBucketId === bucket.Id)
					.reduce((sum, entry) => sum + entry.OwnedEndTime - entry.OwnedStartTime, 0)).toBe(todaySeconds);

				// The goal starts today, so only today scores it.
				expect(await goalSeconds(today.toISODate()!)).toBe(todaySeconds);
				expect(await entrySeconds(today.toISODate()!)).toBe(todaySeconds);
				expect(await entrySeconds(yesterday.toISODate()!)).toBe(yesterdaySeconds);

				const progress = (await (await request.get("/api/goal/progress")).json()) as { GoalId: number; Duration: number }[];
				expect(progress.find((status) => status.GoalId === goal.Id)?.Duration).toBe(todaySeconds);

				// Yesterday's Day Summary lists the part of the entry yesterday counts.
				await nav.open(`/day/${yesterday.toISODate()}`);
				const block = page.getByRole("link").filter({ hasText: description });
				await expect(block).toContainText(/11:00\sPM/);
				await expect(block).toContainText(renderedEnd);
			}
			finally {
				await save("end_time");
			}
		});
	}
});
