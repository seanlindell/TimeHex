import { accountNow, accountTime, uniqueSuffix } from "./support/data";
import { expect, test } from "./support/fixtures";

/**
 * The "Entry Day Ownership" setting decides which day an entry crossing
 * midnight counts towards on every screen, not only the today list
 * (hackathon 2026-11-30, USE-1 from the simulated-usage lens).
 */
test.describe("entry day ownership", () => {
	test("USE-1: split_time and start_time entry ownership apply to Day Summary and goals, not only Time Activity Today", async ({ request, api }) => {
		const bucket = await api.createBucket({ name: `Split ${uniqueSuffix()}` });
		const goal = await api.createGoal({ bucketIds: [bucket.Id], minimumSeconds: 7200, name: `SplitGoal ${uniqueSuffix()}` });

		// 2-hour entry crossing midnight into today (23:00 yesterday -> 01:00 today).
		const start = accountTime(1, 23, 0);
		const end = accountTime(0, 1, 0);
		await api.createEntry({ bucketId: bucket.Id, startTime: start, endTime: end, description: "Midnight crossing" });

		const settings = (await (await request.get("/api/user/settings")).json()) as {
			Username: string;
			Email: string;
			TimezoneId: number;
			DayCompletionStyle: string;
			ForgottenTimerHours: number;
		};

		// Switch Entry Day Ownership to "Split the entry across the days".
		const saveRes = await request.post("/api/user/settings", {
			data: {
				username: settings.Username,
				email: settings.Email,
				timeZoneId: settings.TimezoneId,
				entryFillType: "split_time",
				dayCompletionStyle: settings.DayCompletionStyle,
				forgottenTimerHours: settings.ForgottenTimerHours,
			},
		});
		expect(saveRes.ok()).toBe(true);

		try {
			const todayIso = accountNow().toISODate()!;
			const todayEntries = (await (await request.get("/api/entry/today")).json()) as { StartTime: number; EndTime: number; TimeBucketId: number }[];
			const dayComposite = (await (await request.get(`/api/composite/day?date=${todayIso}`)).json()) as {
				entries: { start_time: number; end_time: number; time_bucket_id: number }[];
				goalStatuses: { goalId: number; duration: number }[];
			};

			const todayWidgetSeconds = todayEntries
				.filter((entry) => entry.TimeBucketId === bucket.Id)
				.reduce((sum, entry) => sum + (entry.EndTime - entry.StartTime), 0);
			const daySummaryGoal = dayComposite.goalStatuses.find((status) => status.goalId === goal.Id);

			// Time Activity Today correctly clips the entry to 1 hour (3600s).
			expect(todayWidgetSeconds).toBe(3600);
			// Bug: CompositeService / PercentageService ignore entry_fill_type and report 7200s.
			expect(daySummaryGoal?.duration).toBe(3600);
		}
		finally {
			await request.post("/api/user/settings", {
				data: {
					username: settings.Username,
					email: settings.Email,
					timeZoneId: settings.TimezoneId,
					entryFillType: "end_time",
					dayCompletionStyle: settings.DayCompletionStyle,
					forgottenTimerHours: settings.ForgottenTimerHours,
				},
			});
		}
	});
});
