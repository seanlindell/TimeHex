import { mockDayCacheService } from "~~/test/helpers/dayCache";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
	SettingsService,
	ACCOUNT_CHANGED_WHILE_SAVING,
	EMAIL_CHANGE_NEEDS_PASSWORD,
	EMAIL_CHANGE_WRONG_PASSWORD,
	EMAIL_CHANGE_NEEDS_RECENT_SIGN_IN,
	RECENT_SIGN_IN_MS,
	SIGN_IN_CLOCK_SKEW_MS,
} from "~~/app/utils/server/services/SettingsService";
import { mockSettingsRepository, mockUserRepository, mockTimezoneRepository, mockTransactionManager, mockEmailVerificationTokenRepository, mockPasswordResetTokenRepository, mockAccountDeletionTokenRepository, mockEmailChangeRequestRepository } from "../helpers/mocks";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import type { ITimezoneRepository } from "~~/app/utils/server/repositories/interfaces/ITimezoneRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { Settings } from "~~/shared/types/repository/Settings";
import type { SettingsCredentials, SettingsUser } from "~~/app/utils/server/services/interfaces/ISettingsService";
import type { IEmailVerificationTokenRepository } from "~~/app/utils/server/repositories/interfaces/IEmailVerificationTokenRepository";
import type { IPasswordResetTokenRepository } from "~~/app/utils/server/repositories/interfaces/IPasswordResetTokenRepository";
import type { IAccountDeletionTokenRepository } from "~~/app/utils/server/repositories/interfaces/IAccountDeletionTokenRepository";
import type { IEmailChangeRequestRepository } from "~~/app/utils/server/repositories/interfaces/IEmailChangeRequestRepository";
import { EMAIL_CHANGE_LIFETIME_SECONDS } from "~~/shared/utils/emailChange";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";


describe("SettingsService", () => {
	let settingsRepository: ISettingsRepository;
	let userRepository: IUserRepository;
	let timezoneRepository: ITimezoneRepository;
	let transactionManager: ITransactionManager;
	let dayCacheService: ReturnType<typeof mockDayCacheService>;
	let emailVerificationTokenRepository: IEmailVerificationTokenRepository;
	let passwordResetTokenRepository: IPasswordResetTokenRepository;
	let accountDeletionTokenRepository: IAccountDeletionTokenRepository;
	let emailChangeRequestRepository: IEmailChangeRequestRepository;
	let service: SettingsService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T12:00:00.000Z"));
		settingsRepository = mockSettingsRepository();
		userRepository = mockUserRepository();
		timezoneRepository = mockTimezoneRepository();
		transactionManager = mockTransactionManager();
		emailVerificationTokenRepository = mockEmailVerificationTokenRepository();
		dayCacheService = mockDayCacheService(transactionManager);
		passwordResetTokenRepository = mockPasswordResetTokenRepository();
		accountDeletionTokenRepository = mockAccountDeletionTokenRepository();
		emailChangeRequestRepository = mockEmailChangeRequestRepository();
		service = new SettingsService({
			dayCacheService,
			settingsRepository,
			userRepository,
			timezoneRepository,
			emailVerificationTokenRepository,
			passwordResetTokenRepository,
			accountDeletionTokenRepository,
			emailChangeRequestRepository,
		});
		// The stored account: verified, with a password, at the email `input` keeps.
		vi.mocked(userRepository.getUserById).mockResolvedValue(storedUser());
		vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ forgotten_timer_hours: 3 }));
		vi.mocked(timezoneRepository.getTimezoneById).mockImplementation(async id => ({ id, name: "America/Chicago" }));
		vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
		// Locked inside the transaction, the settings row is the one stored.
		vi.mocked(settingsRepository.getSettingsByUserIdForUpdate).mockImplementation((id) => settingsRepository.getSettingsByUserId(id));
		// Locked inside the transaction, the account is as it was read.
		vi.mocked(userRepository.getUserByIdForUpdate).mockImplementation((id) => userRepository.getUserById(id));
		vi.mocked(userRepository.updateUserProfile).mockResolvedValue("updated");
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

	const storedUser = (overrides: Partial<RepositoryUser> = {}): RepositoryUser => ({
		id: 7,
		username: "sean",
		email: "sean@example.com",
		email_verified: true,
		password: "stored-hash",
		google_id: null,
		...overrides,
	});

	/** An authorized request that proved nothing more: an API key, or a session without the password. */
	const noProof: SettingsCredentials = { VerifiedPasswordHash: null, BrowserSignedInAt: null };
	const withPassword: SettingsCredentials = { VerifiedPasswordHash: "stored-hash", BrowserSignedInAt: null };
	/** An instance without email delivery, where an email change applies at once. */
	const immediate = { HoldEmailChange: false };

	const repoSettings = (overrides: Partial<Settings> = {}): Settings => ({
		id: 1,
		user_id: 7,
		timezone_id: 100,
		entry_fill_type: "end_time",
		goal_percentage_calculation_type: "weight_per_goal",
		day_completion_style: "dot",
		forgotten_timer_hours: 4,
		clock_format: "automatic",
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
				forgotten_timer_hours: 4,
				clock_format: "24_hour",
			});

			expect(await service.getUserSettings(7)).toEqual({
				Username: "",
				Email: "",
				EmailVerified: false,
				TimezoneId: 100,
				EntryFillType: "split_time",
				GoalPercentageCalculationType: "weight_per_minute",
				DayCompletionStyle: "bar",
				ForgottenTimerHours: 4,
				ClockFormat: "24_hour",
				PendingEmail: null,
				PendingEmailExpiresAt: null,
			});
		});

		const view = {
			username: "sean",
			email: "sean@example.com",
			emailVerified: true,
			timezone_id: 100,
			entry_fill_type: "end_time" as const,
			goal_percentage_calculation_type: "weight_per_goal" as const,
			day_completion_style: "dot" as const,
			forgotten_timer_hours: 4,
			clock_format: "automatic" as const,
		};
		const pendingRow = (expiresAt: number) => ({
			id: 3,
			user_id: 7,
			old_email: "sean@example.com",
			new_email: "new@example.com",
			token: "digest",
			cancel_token: "cancel-digest",
			expires_at: expiresAt,
			active: true,
		});

		it("names a pending email change while its link is live (#319)", async () => {
			vi.mocked(settingsRepository.getUserSettingsView).mockResolvedValue(view);
			const expiresAt = Math.floor(Date.now() / 1000) + 600;
			vi.mocked(emailChangeRequestRepository.getActiveRequestByUserId).mockResolvedValue(pendingRow(expiresAt));

			expect(await service.getUserSettings(7)).toMatchObject({
				Email: "sean@example.com",
				PendingEmail: "new@example.com",
				PendingEmailExpiresAt: expiresAt,
			});
		});

		it("does not name a pending change whose link has expired", async () => {
			vi.mocked(settingsRepository.getUserSettingsView).mockResolvedValue(view);
			vi.mocked(emailChangeRequestRepository.getActiveRequestByUserId).mockResolvedValue(pendingRow(Math.floor(Date.now() / 1000)));

			expect(await service.getUserSettings(7)).toMatchObject({ PendingEmail: null, PendingEmailExpiresAt: null });
		});
	});

	describe("cancelEmailChange", () => {
		it("deletes the account's pending request and says whether there was one", async () => {
			vi.mocked(emailChangeRequestRepository.deleteRequestsByUserId).mockResolvedValue(true);

			expect(await service.cancelEmailChange(7)).toBe(true);
			expect(emailChangeRequestRepository.deleteRequestsByUserId).toHaveBeenCalledWith(7);
		});
	});

	describe("isEmailChange", () => {
		it("compares the trimmed and case-folded address with the stored one", async () => {
			expect(await service.isEmailChange(7, " sean@example.com ")).toBe(false);
			expect(await service.isEmailChange(7, "Sean@Example.COM")).toBe(false);
			expect(await service.isEmailChange(7, "new@example.com")).toBe(true);
			expect(await service.isEmailChange(7, undefined)).toBe(false);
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

        it.each([-1, 25, 1.5, "4", null, NaN])("refuses invalid reminder hours %s", async (forgottenTimerHours) => {
            vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
            expect((await service.updateUserSettings(currentUser, { ...input, forgottenTimerHours }, noProof)).Success).toBe(false);
            expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
            expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
        });
        it.each([0, 1, 4, 24])("saves reminder interval %s", async (forgottenTimerHours) => {
            vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
            expect((await service.updateUserSettings(currentUser, { ...input, forgottenTimerHours }, noProof)).Success).toBe(true);
            expect(settingsRepository.updateSettings).toHaveBeenCalledWith(7, expect.objectContaining({ forgotten_timer_hours: forgottenTimerHours }));
        });

		it("rejects when the email is already used by another account", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([
				{ id: 8, username: "x", email: "sean@example.com", email_verified: true, password: null, google_id: null },
			]);

			const result = await service.updateUserSettings(currentUser, { ...input, email: "other@example.com" }, noProof);

			expect(result).toEqual({ Success: false, Message: "Email already in use", MarkEmailVerified: false });
			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
			expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
		});

		it("writes only the changed username and keeps email verified", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 100 }));

			const result = await service.updateUserSettings(currentUser, input, noProof);

			expect(result).toEqual({
				Success: true,
				Message: "Settings updated",
				MarkEmailVerified: true,
				Username: "sean2",
				EmailChanged: false,
				Email: "sean@example.com",
			});
			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
			// The address and its verification are left as stored; the flag
			// for the session is the stored one.
			expect(userRepository.updateUserProfile).toHaveBeenCalledWith(7, { username: "sean2" });
			// Timezone unchanged → no history row written.
			expect(timezoneRepository.createTimezoneHistory).not.toHaveBeenCalled();
		});

		it("refuses a blank username", async () => {
			const result = await service.updateUserSettings(currentUser, { ...input, username: "   " }, noProof);

			expect(result.Success).toBe(false);
			expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
		});

		it("refuses a username longer than the column holds, with a message", async () => {
			const result = await service.updateUserSettings(currentUser, { ...input, username: "N".repeat(256) }, noProof);

			expect(result.Success).toBe(false);
			expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
		});
		it("API-7: rejects invalid settings enums before DB writes", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			const badFill = await service.updateUserSettings(
				currentUser,
				{
					username: "alice",
					email: "sean@example.com",
					timeZoneId: 1,
					entryFillType: "bogus" as "end_time",
					percentageCalculationType: "weight_per_goal",
				},
				noProof,
			);
			expect(badFill.Success).toBe(false);

			const badCalc = await service.updateUserSettings(
				currentUser,
				{
					username: "alice",
					email: "sean@example.com",
					timeZoneId: 1,
					entryFillType: "end_time",
					percentageCalculationType: "bogus" as "weight_per_goal",
				},
				noProof,
			);
			expect(badCalc.Success).toBe(false);

			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
		});

		it.each(["timeZoneId", "entryFillType"] as const)("refuses a full save missing %s", async field => {
			const result = await service.updateUserSettings(currentUser, { ...input, [field]: undefined }, noProof);
			expect(result.Success).toBe(false);
			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
		});

		it("leaves goal weighting unchanged when an older client omits it from a full save", async () => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({
				goal_percentage_calculation_type: "weight_per_minute",
			}));
			const result = await service.updateUserSettings(currentUser, {
				...input,
				entryFillType: "split_time",
				percentageCalculationType: undefined,
			}, noProof);

			expect(result.Success).toBe(true);
			expect(settingsRepository.updateSettings).toHaveBeenCalledExactlyOnceWith(7, { entry_fill_type: "split_time" });
		});

		it("rejects a day completion style that is not in the list", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

			const result = await service.updateUserSettings(currentUser, { ...input, dayCompletionStyle: "neon" }, noProof);

			expect(result).toEqual({ Success: false, Message: "Unknown day completion style", MarkEmailVerified: false });
			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
			expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
		});

		it("leaves the day completion style alone when the client does not send one", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings());

			const result = await service.updateUserSettings(currentUser, { ...input, dayCompletionStyle: undefined }, noProof);

			expect(result.Success).toBe(true);
			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
		});

		it("stores a chosen clock format, and nothing when it is the stored one or left out (#356)", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			const save = (clockFormat?: unknown) => service.updateUserSettings(currentUser, { partial: true, clockFormat }, noProof);

			expect((await save("24_hour")).Success).toBe(true);
			expect(settingsRepository.updateSettings).toHaveBeenCalledExactlyOnceWith(7, { clock_format: "24_hour" });

			expect((await save("automatic")).Success).toBe(true);
			expect((await save()).Success).toBe(true);
			expect(settingsRepository.updateSettings).toHaveBeenCalledOnce();
		});

		it.each(["24", "h23", "", null, 24])("rejects the clock format %s", async (clockFormat) => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

			const result = await service.updateUserSettings(currentUser, { partial: true, clockFormat }, noProof);

			expect(result).toEqual({ Success: false, Message: "Unknown clock format", MarkEmailVerified: false });
			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
		});

		it("holds an email change until the new address confirms it (#319)", async () => {
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 100 }));

			const result = await service.updateUserSettings(currentUser, { ...input, email: "new@example.com" }, withPassword);

			// The account keeps its address and its verification.
			expect(result).toMatchObject({
				Success: true,
				MarkEmailVerified: true,
				Email: "sean@example.com",
				EmailChanged: false,
				PendingEmailChange: {
					OldEmail: "sean@example.com",
					NewEmail: "new@example.com",
					ExpiresAt: Math.floor(Date.now() / 1000) + EMAIL_CHANGE_LIFETIME_SECONDS,
				},
			});
			expect(userRepository.updateUserProfile).toHaveBeenCalledWith(7, { username: "sean2" });
			const pending = result.PendingEmailChange!;
			expect(pending.Token).not.toBe(pending.CancelToken);
			expect(emailChangeRequestRepository.createRequest).toHaveBeenCalledWith({
				user_id: 7,
				old_email: "sean@example.com",
				new_email: "new@example.com",
				token: pending.Token,
				cancel_token: pending.CancelToken,
				expires_at: pending.ExpiresAt,
				active: false,
			});
			// The old address's links stay good: it is still the account's.
			expect(emailVerificationTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
			expect(passwordResetTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
			expect(accountDeletionTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
		});

		it("replaces an earlier pending change, under the auth-token lock and before the user row", async () => {
			await service.updateUserSettings(currentUser, { ...input, email: "new@example.com" }, withPassword);

			const lockAt = vi.mocked(userRepository.lockUserAuthTokens).mock.invocationCallOrder[0]!;
			const deleteAt = vi.mocked(emailChangeRequestRepository.deleteRequestsByUserId).mock.invocationCallOrder[0]!;
			const createAt = vi.mocked(emailChangeRequestRepository.createRequest).mock.invocationCallOrder[0]!;
			const userAt = vi.mocked(userRepository.getUserByIdForUpdate).mock.invocationCallOrder[0]!;
			expect(emailChangeRequestRepository.deleteRequestsByUserId).toHaveBeenCalledWith(7);
			expect(lockAt).toBeLessThan(deleteAt);
			expect(deleteAt).toBeLessThan(createAt);
			expect(createAt).toBeLessThan(userAt);
		});

		it("leaves a pending change alone when a save keeps the address", async () => {
			await service.updateUserSettings(currentUser, input, noProof);

			expect(emailChangeRequestRepository.deleteRequestsByUserId).not.toHaveBeenCalled();
			expect(emailChangeRequestRepository.createRequest).not.toHaveBeenCalled();
		});

		it("marks email unverified when the email changes on an instance without email", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 100 }));

			const result = await service.updateUserSettings(currentUser, { ...input, email: "new@example.com" }, withPassword, immediate);

			expect(result.MarkEmailVerified).toBe(false);
			expect(result.EmailChanged).toBe(true);
			expect(result.PendingEmailChange).toBeUndefined();
			expect(emailChangeRequestRepository.createRequest).not.toHaveBeenCalled();
			// A request an earlier, configured instance left pending dies with the change.
			expect(emailChangeRequestRepository.deleteRequestsByUserId).toHaveBeenCalledWith(7);
			expect(userRepository.updateUserProfile).toHaveBeenCalledWith(7, {
				username: "sean2",
				email: "new@example.com",
				email_verified: false,
			});
		});

		it("deletes verification links still in flight when the email changes at once, inside the write transaction", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(transactionManager.run).mockImplementation(async (work) => {
				expect(emailVerificationTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
				expect(passwordResetTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
				expect(accountDeletionTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
				const value = await work();
				expect(emailVerificationTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
				// SEC-9 / DAT-2: reset links and deletion codes went to the old address too.
				expect(passwordResetTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
				expect(accountDeletionTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
				return value;
			});

			await service.updateUserSettings(currentUser, { ...input, email: "new@example.com" }, withPassword, immediate);

			expect(transactionManager.run).toHaveBeenCalledTimes(1);
		});

		it("keeps verification links when the email is unchanged", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

			await service.updateUserSettings(currentUser, input, noProof);

			expect(emailVerificationTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
			expect(passwordResetTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
			expect(accountDeletionTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
		});

		// Hackathon security review S1: an `edit` API key (or a session left
		// open) could change the email with no password, then reset the
		// password through the new address and lock the owner out.
		describe("changing the email", () => {
			const change = { ...input, email: "attacker@example.com" };

			it("refuses an account with a password unless the request proved it", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

				const result = await service.updateUserSettings(currentUser, change, noProof);

				expect(result).toEqual({ Success: false, Message: EMAIL_CHANGE_NEEDS_PASSWORD, MarkEmailVerified: false });
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
				expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
			});

			it("reports an incorrect password instead of asking for one when a wrong password was supplied (ACC-8)", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

				const result = await service.updateUserSettings(currentUser, change, {
					VerifiedPasswordHash: null,
					PasswordProvided: true,
					BrowserSignedInAt: Date.now(),
				});

				expect(result).toEqual({ Success: false, Message: EMAIL_CHANGE_WRONG_PASSWORD, MarkEmailVerified: false });
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
				expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
			});

			it("refuses even a fresh browser session without the password", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

				const result = await service.updateUserSettings(currentUser, change, {
					VerifiedPasswordHash: null,
					BrowserSignedInAt: Date.now(),
				});

				expect(result.Message).toBe(EMAIL_CHANGE_NEEDS_PASSWORD);
			});

			it("compares against the stored email, not the caller's copy of it", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
				// A session sealed before an earlier change still carries the old address.
				vi.mocked(userRepository.getUserById).mockResolvedValue(storedUser({ email: "current@example.com" }));

				const result = await service.updateUserSettings(
					{ ...currentUser, email: "attacker@example.com" },
					change,
					noProof,
				);

				expect(result.Message).toBe(EMAIL_CHANGE_NEEDS_PASSWORD);
			});

			it("treats surrounding whitespace and letter-case-only edits as no change (ACC-9)", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

				const padded = await service.updateUserSettings(currentUser, { ...input, email: "  sean@example.com " }, noProof);
				expect(padded).toMatchObject({ Success: true, MarkEmailVerified: true, Email: "sean@example.com" });

				const recased = await service.updateUserSettings(currentUser, { ...input, email: "Sean@Example.COM" }, noProof);
				expect(recased).toMatchObject({ Success: true, MarkEmailVerified: true, Email: "sean@example.com" });
				expect(emailVerificationTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
				expect(passwordResetTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
				expect(accountDeletionTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
			});

			it("normalizes a new email address before lookup and persistence", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

				const result = await service.updateUserSettings(
					currentUser,
					{ ...input, email: "  New.Owner@Example.COM  " },
					withPassword,
				);

				expect(userRepository.getOtherUserByEmail).toHaveBeenCalledWith("new.owner@example.com", 7);
				expect(emailChangeRequestRepository.createRequest).toHaveBeenCalledWith(
					expect.objectContaining({ new_email: "new.owner@example.com" }),
				);
				expect(result).toMatchObject({
					Success: true,
					PendingEmailChange: { NewEmail: "new.owner@example.com" },
				});
			});

			it.each([
				"not-an-email",
				"user@localhost",
				"user name@example.com",
				`${"a".repeat(65)}@example.com`,
				["new@example.com"] as unknown as string,
				{ email: "new@example.com" } as unknown as string,
			])("refuses an invalid new email address %j without touching the database", async (badEmail) => {
				const result = await service.updateUserSettings(currentUser, { ...input, email: badEmail }, withPassword);

				expect(result.Success).toBe(false);
				expect(userRepository.getOtherUserByEmail).not.toHaveBeenCalled();
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
				expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
			});

			it("canonicalizes a legacy mixed-case stored email without un-verifying, unless another legacy row collides", async () => {
				vi.mocked(userRepository.getUserById).mockResolvedValue(storedUser({ email: "Sean@Example.com", email_verified: true }));
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

				const canonicalized = await service.updateUserSettings(currentUser, { ...input, email: "sean@example.com" }, noProof);
				expect(canonicalized).toMatchObject({ Success: true, MarkEmailVerified: true, Email: "sean@example.com" });
				expect(userRepository.updateUserProfile).toHaveBeenCalledWith(7, { username: "sean2", email: "sean@example.com" });

				vi.mocked(userRepository.updateUserProfile).mockClear();
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([
					storedUser({ id: 9, email: "sean@example.com" }),
				]);
				const colliding = await service.updateUserSettings(currentUser, { ...input, email: "Sean@Example.com" }, noProof);
				expect(colliding).toMatchObject({ Success: true, MarkEmailVerified: true, Email: "Sean@Example.com" });
				expect(userRepository.updateUserProfile).toHaveBeenCalledWith(7, { username: "sean2" });
			});

			it("lets an account without a password change it from a browser session signed in moments ago", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
				vi.mocked(userRepository.getUserById).mockResolvedValue(storedUser({ password: null, google_id: "g-1" }));

				const result = await service.updateUserSettings(currentUser, change, {
					VerifiedPasswordHash: null,
					BrowserSignedInAt: Date.now() - RECENT_SIGN_IN_MS + 1000,
				});

				expect(result).toMatchObject({ Success: true, PendingEmailChange: { NewEmail: "attacker@example.com" } });
			});

			// A sign-in time in the future (a clock behind the one that signed the
			// session in, or moved back) is believed only within a small skew.
			it("does not believe a sign-in time far in the future", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
				vi.mocked(userRepository.getUserById).mockResolvedValue(storedUser({ password: null, google_id: "g-1" }));

				const ahead = await service.updateUserSettings(currentUser, change, {
					VerifiedPasswordHash: null,
					BrowserSignedInAt: Date.now() + SIGN_IN_CLOCK_SKEW_MS + 60_000,
				});
				const skewed = await service.updateUserSettings(currentUser, change, {
					VerifiedPasswordHash: null,
					BrowserSignedInAt: Date.now() + SIGN_IN_CLOCK_SKEW_MS - 1000,
				});

				expect(ahead.Message).toBe(EMAIL_CHANGE_NEEDS_RECENT_SIGN_IN);
				expect(skewed.Success).toBe(true);
			});

			it("refuses an account without a password from an older session or an API key", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
				vi.mocked(userRepository.getUserById).mockResolvedValue(storedUser({ password: null, google_id: "g-1" }));

				const stale = await service.updateUserSettings(currentUser, change, {
					VerifiedPasswordHash: null,
					BrowserSignedInAt: Date.now() - RECENT_SIGN_IN_MS - 1000,
				});
				const key = await service.updateUserSettings(currentUser, change, noProof);

				expect(stale.Message).toBe(EMAIL_CHANGE_NEEDS_RECENT_SIGN_IN);
				expect(key.Message).toBe(EMAIL_CHANGE_NEEDS_RECENT_SIGN_IN);
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
			});

			it("refuses a password that matched a hash the account no longer has", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

				const result = await service.updateUserSettings(currentUser, change, {
					VerifiedPasswordHash: "hash-before-a-reset",
					BrowserSignedInAt: null,
				});

				expect(result.Message).toBe(EMAIL_CHANGE_NEEDS_PASSWORD);
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
			});

			// The checks above read the account; a save racing another (an email
			// change, a password reset) must not write over what it did not see.
			it("rolls back and refuses when the email changed after it was checked", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
				vi.mocked(userRepository.getUserByIdForUpdate).mockResolvedValue(storedUser({ email: "moved@example.com" }));

				const result = await service.updateUserSettings(currentUser, change, withPassword);

				expect(result).toEqual({ Success: false, Message: ACCOUNT_CHANGED_WHILE_SAVING, MarkEmailVerified: false });
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
				expect(timezoneRepository.createTimezoneHistory).not.toHaveBeenCalled();
			});

			it("rolls back and refuses an email change when the password changed after it was checked", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
				vi.mocked(userRepository.getUserByIdForUpdate).mockResolvedValue(storedUser({ password: "hash-after-reset" }));

				const result = await service.updateUserSettings(currentUser, change, withPassword);

				expect(result.Message).toBe(ACCOUNT_CHANGED_WHILE_SAVING);
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
			});

			it("refuses, without a database error, an address another account took after the check", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
				vi.mocked(userRepository.updateUserProfile).mockResolvedValue("email_taken");

				const result = await service.updateUserSettings(currentUser, change, withPassword, immediate);

				expect(result).toEqual({ Success: false, Message: "Email already in use", MarkEmailVerified: false });
			});

			it("writes nothing to the user row when a save changes neither username nor email", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

				const result = await service.updateUserSettings(currentUser, { ...input, username: undefined }, noProof);

				expect(result).toMatchObject({ Success: true, MarkEmailVerified: true, Username: "sean" });
				expect(userRepository.updateUserProfile).not.toHaveBeenCalled();
			});

			it("deletes the links in flight before writing the user row", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

				await service.updateUserSettings(currentUser, change, withPassword, immediate);

				const tokensAt = vi.mocked(emailVerificationTokenRepository.deleteTokensByUserId).mock.invocationCallOrder[0]!;
				const userAt = vi.mocked(userRepository.getUserByIdForUpdate).mock.invocationCallOrder[0]!;
				expect(tokensAt).toBeLessThan(userAt);
			});

			// Signup once stored addresses as typed, spaces included.
			it("takes a stored address with surrounding spaces as unchanged, and stores it trimmed", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
				vi.mocked(userRepository.getUserById).mockResolvedValue(storedUser({ email: " sean@example.com " }));

				const result = await service.updateUserSettings(currentUser, input, noProof);

				// No password needed, verification untouched, and the row and the
				// session get the same trimmed address.
				expect(result).toMatchObject({ Success: true, MarkEmailVerified: true, Email: "sean@example.com" });
				expect(userRepository.updateUserProfile).toHaveBeenCalledWith(7, { username: "sean2", email: "sean@example.com" });
			});

			it("still lets a key or session change the other settings without a password", async () => {
				vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

				const result = await service.updateUserSettings(currentUser, { ...input, timeZoneId: 200 }, noProof);

				expect(result.Success).toBe(true);
			});
		});

		it("refuses a request with no email instead of throwing", async () => {
			const result = await service.updateUserSettings(
				currentUser,
				{ ...input, email: undefined as unknown as string },
				noProof,
			);

			expect(result).toEqual({ Success: false, Message: "Email is required", MarkEmailVerified: false });
		});

		it("refuses a blank email in place of a stored address", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);

			const result = await service.updateUserSettings(currentUser, { ...input, email: "  " }, withPassword);

			expect(result).toEqual({ Success: false, Message: "Email is required", MarkEmailVerified: false });
		});

		// An earlier release let the form save an empty email.
		it("lets an account with a legacy blank email save its other settings", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(userRepository.getUserById).mockResolvedValue(storedUser({ email: "", email_verified: false }));

			const result = await service.updateUserSettings(currentUser, { ...input, email: "" }, noProof);

			expect(result).toMatchObject({ Success: true, Email: "" });
		});

		it("writes a timezone-history row when the timezone changes", async () => {
			vi.mocked(userRepository.getOtherUserByEmail).mockResolvedValue([]);
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 999 }));

			await service.updateUserSettings(currentUser, input, noProof);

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

			await service.updateUserSettings(currentUser, input, noProof);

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

		it("rejects NUL bytes, >255 chars, blanks, and non-strings before querying timezones (#282, API-14)", async () => {
			for (const bad of ["UTC\u0000", "z".repeat(256), "   ", 123 as unknown as string]) {
				const result = await service.updateTimezoneByName(7, "sean", bad);
				expect(result.Success).toBe(false);
			}
			expect(timezoneRepository.getTimezoneByName).not.toHaveBeenCalled();
		});

		it("updates the saved timezone and writes a history row when it changes", async () => {
			const read = vi.spyOn(dayCacheService, "read");
			vi.mocked(timezoneRepository.getTimezoneByName).mockResolvedValue({ id: 200, name: "America/Chicago" });
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 100 }));

			const result = await service.updateTimezoneByName(7, "sean", "America/Chicago");

			expect(result).toEqual({ Success: true, Message: "Timezone updated" });
			expect(read).toHaveBeenCalledWith(7, expect.any(Function));
			expect(settingsRepository.updateSettings).toHaveBeenCalledWith(7, { timezone_id: 200 });
			expect(timezoneRepository.createTimezoneHistory).toHaveBeenCalledWith({
				user_id: 7,
				timezone_id: 200,
				changed_at: Math.floor(Date.now() / 1000),
				changed_by: "sean",
			});
		});

		it("keeps settings and cache intact when the timezone is unchanged", async () => {
			const invalidate = vi.spyOn(dayCacheService, "invalidate");
			vi.mocked(timezoneRepository.getTimezoneByName).mockResolvedValue({ id: 100, name: "America/New_York" });
			vi.mocked(settingsRepository.getSettingsByUserId).mockResolvedValue(repoSettings({ timezone_id: 100 }));

			const result = await service.updateTimezoneByName(7, "sean", "America/New_York");

			expect(result).toEqual({ Success: true, Message: "Timezone updated" });
			expect(settingsRepository.updateSettings).not.toHaveBeenCalled();
			expect(timezoneRepository.createTimezoneHistory).not.toHaveBeenCalled();
			expect(invalidate).not.toHaveBeenCalled();
		});
	});
});
