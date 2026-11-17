import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { SettingsService } from "~~/app/utils/server/services/SettingsService";
import { mockDayRecordRepository, mockSettingsRepository, mockUserRepository, mockTimezoneRepository, mockTransactionManager } from "../helpers/mocks";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import type { ITimezoneRepository } from "~~/app/utils/server/repositories/interfaces/ITimezoneRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { Settings } from "~~/shared/types/repository/Settings";
import type { SettingsUser } from "~~/app/utils/server/services/interfaces/ISettingsService";

describe("SettingsService", () => {
	let settingsRepository: ISettingsRepository;
	let userRepository: IUserRepository;
	let timezoneRepository: ITimezoneRepository;
	let transactionManager: ITransactionManager;
	const dayRecordRepository = mockDayRecordRepository();
	let service: SettingsService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T12:00:00.000Z"));
		settingsRepository = mockSettingsRepository();
		userRepository = mockUserRepository();
		timezoneRepository = mockTimezoneRepository();
		transactionManager = mockTransactionManager();
		service = new SettingsService({ dayRecordRepository, settingsRepository, userRepository, timezoneRepository, transactionManager });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	const currentUser: SettingsUser = {
		id: 7,
		username: "sean",
		email: "sean@example.com",
		emailVerified: true,
	};

	const repoSettings = (overrides: Partial<Settings> = {}): Settings => ({
		id: 1,
		user_id: 7,
		timezone_id: 100,
		entry_fill_type: "end_time",
		goal_percentage_calculation_type: "weight_per_goal",
		day_completion_style: "dot",
		...overrides,
	});

	describe("getUserSettings", () => {
		it("returns null when there is no settings view", async () => {
			vi.mocked(settingsRepository.getUserSettingsView).mockResolvedValue(null);

			expect(await service.getUserSettings(7)).toBeNull();
		});

		it("maps the settings view, defaulting null username/email/verified", async () => {
			vi.mocked(settingsRepository.getUserSettingsView).mockResolvedValue({
				username: null,
				email: null,
				emailVerified: null,
				timezone_id: 100,
				entry_fill_type: "split_time",
				goal_percentage_calculation_type: "weight_per_minute",
				day_completion_style: "bar",
			});

			expect(await service.getUserSettings(7)).toEqual({
				Username: "",
				Email: "",
				EmailVerified: false,
				TimezoneId: 100,
				EntryFillType: "split_time",
				GoalPercentageCalculationType: "weight_per_minute",
				DayCompletionStyle: "bar",
			});
		});
	});

	describe("updateUserSettings", () => {
		const input = {
			username: "sean2",
			email: "sean@example.com",
			timeZoneId: 100,
			entryFillType: "end_time" as const,
			percentageCalculationType: "weight_per_goal" as const,
			dayCompletionStyle: "dot" as const,
		};

		it("rejects when the email is already used by another account", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([
				{ id: 8, username: "x", email: "sean@example.com", email_verified: true, password: null, google_id: null },
			]);

			const result = await service.updateUserSettings(currentUser, input);

			expect(result).toEqual({ Success: false, Message: "Email already in use", MarkEmailVerified: false });
			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
			expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
		});

		it("updates settings and profile, keeping email verified when the email is unchanged", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 100 }));

			const result = await service.updateUserSettings(currentUser, input);

			expect(result).toEqual({ Success: true, Message: "Settings updated", MarkEmailVerified: true });
			expect(settingsRepository.updateSettings).toHaveBeenCalledWith(7, {
				timezone_id: 100,
				entry_fill_type: "end_time",
				goal_percentage_calculation_type: "weight_per_goal",
				day_completion_style: "dot",
			});
			expect(userRepository.updateUserProfile).toHaveBeenCalledWith(7, {
				username: "sean2",
				email: "sean@example.com",
				email_verified: true,
			});
			// Timezone unchanged → no history row written.
			expect(timezoneRepository.createTimezoneHistory).not.toHaveBeenCalled();
		});

		it("rejects a day completion style that is not in the list", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

			const result = await service.updateUserSettings(currentUser, { ...input, dayCompletionStyle: "neon" });

			expect(result).toEqual({ Success: false, Message: "Unknown day completion style", MarkEmailVerified: false });
			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
			expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
		});

		it("leaves the day completion style alone when the client does not send one", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings());

			const result = await service.updateUserSettings(currentUser, { ...input, dayCompletionStyle: undefined });

			expect(result.Success).toBe(true);
			expect(settingsRepository.updateSettings).toHaveBeenCalledWith(7, expect.objectContaining({ day_completion_style: undefined }));
		});

		it("marks email unverified when the email changes", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 100 }));

			const result = await service.updateUserSettings(currentUser, { ...input, email: "new@example.com" });

			expect(result.MarkEmailVerified).toBe(false);
			expect(userRepository.updateUserProfile).toHaveBeenCalledWith(7, {
				username: "sean2",
				email: "new@example.com",
				email_verified: false,
			});
		});

		it("writes a timezone-history row when the timezone changes", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 999 }));

			await service.updateUserSettings(currentUser, input);

			expect(timezoneRepository.createTimezoneHistory).toHaveBeenCalledTimes(2);
			expect(timezoneRepository.createTimezoneHistory).toHaveBeenCalledWith({
				user_id: 7,
				timezone_id: 100,
				changed_at: Math.floor(Date.now() / 1000),
				changed_by: "sean",
			});
		});

		it("does not write timezone history when no previous settings exist", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(null);

			await service.updateUserSettings(currentUser, input);

			expect(timezoneRepository.createTimezoneHistory).not.toHaveBeenCalled();
		});
	});

	describe("getUserTimezone", () => {
		it("returns null when the user has no timezone row", async () => {
			vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue(null);

			expect(await service.getUserTimezone(7)).toBeNull();
		});

		it("maps the repository timezone to a view model", async () => {
			vi.mocked(settingsRepository.getUserTimezone).mockResolvedValue({
				timezoneId: 100,
				timezoneName: "America/New_York",
			});

			expect(await service.getUserTimezone(7)).toEqual({
				TimezoneId: 100,
				TimezoneName: "America/New_York",
			});
		});
	});

	describe("updateTimezoneByName", () => {
		it("fails when the timezone name is unknown", async () => {
			vi.mocked(timezoneRepository.getTimezoneByName).mockResolvedValue(null);

			const result = await service.updateTimezoneByName(7, "sean", "Not/AZone");

			expect(result).toEqual({ Success: false, Message: "Unknown timezone: Not/AZone" });
			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
			expect(timezoneRepository.createTimezoneHistory).not.toHaveBeenCalled();
		});

		it("updates the saved timezone and writes a history row when it changes", async () => {
			vi.mocked(timezoneRepository.getTimezoneByName).mockResolvedValue({ id: 200, name: "America/Chicago" });
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 100 }));

			const result = await service.updateTimezoneByName(7, "sean", "America/Chicago");

			expect(result).toEqual({ Success: true, Message: "Timezone updated" });
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
			expect(settingsRepository.updateSettings).toHaveBeenCalledWith(7, { timezone_id: 200 });
			expect(timezoneRepository.createTimezoneHistory).toHaveBeenCalledWith({
				user_id: 7,
				timezone_id: 200,
				changed_at: Math.floor(Date.now() / 1000),
				changed_by: "sean",
			});
		});

		it("updates settings without a history row when the timezone is unchanged", async () => {
			vi.mocked(timezoneRepository.getTimezoneByName).mockResolvedValue({ id: 100, name: "America/New_York" });
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 100 }));

			const result = await service.updateTimezoneByName(7, "sean", "America/New_York");

			expect(result).toEqual({ Success: true, Message: "Timezone updated" });
			expect(settingsRepository.updateSettings).toHaveBeenCalledWith(7, { timezone_id: 100 });
			expect(timezoneRepository.createTimezoneHistory).not.toHaveBeenCalled();
		});
	});
});
