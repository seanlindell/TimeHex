import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
	UserService,
	UNVERIFIED_ACCOUNT_LIFETIME_MS,
	PURGE_BATCH_LIMIT,
} from "~~/app/utils/server/services/UserService";
import { DEFAULT_TIMEZONE_NAME } from "~~/app/utils/server/services/TimezoneService";
import {
	mockUserRepository,
	mockTimezoneRepository,
	mockSettingsRepository,
	mockDashboardWidgetRepository,
	mockTagRepository,
	mockFlowRepository,
	mockEntryRepository,
	mockDayRecordRepository,
	mockGoalRepository,
	mockGoalOverrideRepository,
	mockBucketRepository,
	mockApiKeyRepository,
	mockEmailVerificationTokenRepository,
	mockPasswordResetTokenRepository,
	mockAccountDeletionTokenRepository,
	mockTransactionManager,
} from "../helpers/mocks";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import { UserIdentityConflictError } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import { SignupsClosedError } from "~~/app/utils/server/services/interfaces/IUserService";
import type { ITimezoneRepository } from "~~/app/utils/server/repositories/interfaces/ITimezoneRepository";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { IDashboardWidgetRepository } from "~~/app/utils/server/repositories/interfaces/IDashboardWidgetRepository";
import type { ITagRepository } from "~~/app/utils/server/repositories/interfaces/ITagRepository";
import type { IFlowRepository } from "~~/app/utils/server/repositories/interfaces/IFlowRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { IDayRecordRepository } from "~~/app/utils/server/repositories/interfaces/IDayRecordRepository";
import type { IGoalRepository } from "~~/app/utils/server/repositories/interfaces/IGoalRepository";
import type { IGoalOverrideRepository } from "~~/app/utils/server/repositories/interfaces/IGoalOverrideRepository";
import type { IBucketRepository } from "~~/app/utils/server/repositories/interfaces/IBucketRepository";
import type { IApiKeyRepository } from "~~/app/utils/server/repositories/interfaces/IApiKeyRepository";
import type { IEmailVerificationTokenRepository } from "~~/app/utils/server/repositories/interfaces/IEmailVerificationTokenRepository";
import type { IPasswordResetTokenRepository } from "~~/app/utils/server/repositories/interfaces/IPasswordResetTokenRepository";
import type { IAccountDeletionTokenRepository } from "~~/app/utils/server/repositories/interfaces/IAccountDeletionTokenRepository";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";

/** The instant every test in this file runs at, so `Date.now()` is assertable. */
const NOW = new Date("2026-06-13T12:00:00.000Z").getTime();

describe("UserService", () => {
	let userRepository: IUserRepository;
	let timezoneRepository: ITimezoneRepository;
	let settingsRepository: ISettingsRepository;
	let dashboardWidgetRepository: IDashboardWidgetRepository;
	let tagRepository: ITagRepository;
	let flowRepository: IFlowRepository;
	let entryRepository: IEntryRepository;
	let dayRecordRepository: IDayRecordRepository;
	let goalRepository: IGoalRepository;
	let goalOverrideRepository: IGoalOverrideRepository;
	let bucketRepository: IBucketRepository;
	let apiKeyRepository: IApiKeyRepository;
	let emailVerificationTokenRepository: IEmailVerificationTokenRepository;
	let passwordResetTokenRepository: IPasswordResetTokenRepository;
	let accountDeletionTokenRepository: IAccountDeletionTokenRepository;
	let transactionManager: ITransactionManager;
	let service: UserService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(NOW);
		userRepository = mockUserRepository();
		timezoneRepository = mockTimezoneRepository();
		// A seeded database always knows the default zone; individual tests
		// override this when they care about the requested one.
		vi.mocked(timezoneRepository.getTimezoneByName).mockImplementation(async (name) =>
			name === DEFAULT_TIMEZONE_NAME ? { id: 155, name } : null,
		);
		settingsRepository = mockSettingsRepository();
		dashboardWidgetRepository = mockDashboardWidgetRepository();
		tagRepository = mockTagRepository();
		flowRepository = mockFlowRepository();
		entryRepository = mockEntryRepository();
		dayRecordRepository = mockDayRecordRepository();
		goalRepository = mockGoalRepository();
		goalOverrideRepository = mockGoalOverrideRepository();
		bucketRepository = mockBucketRepository();
		apiKeyRepository = mockApiKeyRepository();
		emailVerificationTokenRepository = mockEmailVerificationTokenRepository();
		passwordResetTokenRepository = mockPasswordResetTokenRepository();
		accountDeletionTokenRepository = mockAccountDeletionTokenRepository();
		transactionManager = mockTransactionManager();
		service = new UserService({
			userRepository,
			timezoneRepository,
			settingsRepository,
			dashboardWidgetRepository,
			tagRepository,
			flowRepository,
			entryRepository,
			dayRecordRepository,
			goalRepository,
			goalOverrideRepository,
			bucketRepository,
			apiKeyRepository,
			emailVerificationTokenRepository,
			passwordResetTokenRepository,
			accountDeletionTokenRepository,
			transactionManager,
		});
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	const repoUser = (overrides: Partial<RepositoryUser> = {}): RepositoryUser => ({
		id: 7,
		username: "sean",
		email: "sean@example.com",
		email_verified: true,
		password: "hashed",
		google_id: null,
		apple_id: null,
		suspended_until: null,
		verification_email_sent_at: null,
		...overrides,
	});

	const expectedServiceUser = {
		Id: 7,
		Username: "sean",
		Email: "sean@example.com",
		EmailVerified: true,
		Password: "hashed",
		GoogleId: null,
		AppleId: null,
		SuspendedUntil: null,
		VerificationEmailSentAt: null,
	};

	describe("getUserByEmail", () => {
		it("returns null when the user does not exist", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(null);

			expect(await service.getUserByEmail("x@example.com")).toBeNull();
		});

		it("maps the user to a service model when found", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());

			expect(await service.getUserByEmail("sean@example.com")).toEqual(expectedServiceUser);
		});
	});

	describe("getUserById", () => {
		it("returns null when the user does not exist", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.getUserById(7)).toBeNull();
		});

		it("maps the user to a service model when found", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());

			expect(await service.getUserById(7)).toEqual(expectedServiceUser);
		});
	});

	describe("getActiveSuspension", () => {
		it("returns null when the account has never been suspended", async () => {
			vi.mocked(userRepository.getSuspensionByUserId).mockResolvedValue(null);

			expect(await service.getActiveSuspension(7)).toBeNull();
		});

		it("returns the expiry while the suspension is still running", async () => {
			const until = Date.now() + 60_000;
			vi.mocked(userRepository.getSuspensionByUserId).mockResolvedValue(until);

			expect(await service.getActiveSuspension(7)).toBe(until);
		});

		// The column is left in place as a record of what happened, so a stale
		// value must not keep locking the account out.
		it("returns null once the suspension has lapsed", async () => {
			vi.mocked(userRepository.getSuspensionByUserId).mockResolvedValue(Date.now() - 1);

			expect(await service.getActiveSuspension(7)).toBeNull();
		});
	});

	describe("getLoginMethods", () => {
		it("reports every method enabled when google id, apple id, and password are present", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(
				repoUser({ google_id: "g-1", apple_id: "a-1", password: "hash" }),
			);

			expect(await service.getLoginMethods(7)).toEqual({ Google: true, Apple: true, Password: true });
		});

		it("reports every method disabled when the user is missing", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.getLoginMethods(7)).toEqual({ Google: false, Apple: false, Password: false });
		});

		it("reports only the configured method", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ google_id: null, password: "hash" }));

			expect(await service.getLoginMethods(7)).toEqual({ Google: false, Apple: false, Password: true });
		});
	});

	describe("areSignupsOpen", () => {
		it("is open when configuration says so, without asking the database", async () => {
			expect(await service.areSignupsOpen(true)).toBe(true);
			expect(userRepository.hasAnyUser).not.toHaveBeenCalled();
		});

		it("is open on an instance with no account yet, so the first one can be created", async () => {
			vi.mocked(userRepository.hasAnyUser).mockResolvedValue(false);

			expect(await service.areSignupsOpen(false)).toBe(true);
		});

		it("closes by itself once an account exists", async () => {
			vi.mocked(userRepository.hasAnyUser).mockResolvedValue(true);

			expect(await service.areSignupsOpen(false)).toBe(false);
		});
	});

	describe("createUser", () => {
		it("creates the user and settings with the matched timezone id", async () => {
			vi.mocked(userRepository.createUser).mockResolvedValue(99);
			vi.mocked(timezoneRepository.getTimezoneByName).mockResolvedValue({ id: 42, name: "Europe/London" });

			const userId = await service.createUser({
				username: "sean",
				email: "sean@example.com",
				password: "hashed",
				googleId: null,
				emailVerified: false,
				timezone: "Europe/London",
			}, true);

			expect(userId).toBe(99);
			expect(userRepository.createUser).toHaveBeenCalledTimes(1);
			expect(userRepository.createUser).toHaveBeenCalledWith({
				username: "sean",
				email: "sean@example.com",
				password: "hashed",
				google_id: undefined,
				apple_id: undefined,
				email_verified: false,
			});
			expect(settingsRepository.createSettings).toHaveBeenCalledTimes(1);
			expect(settingsRepository.createSettings).toHaveBeenCalledWith({
				user_id: 99,
				timezone_id: 42,
				entry_fill_type: "end_time",
			});
			expect(dashboardWidgetRepository.insertWidgets).toHaveBeenCalledWith([
				{ user_id: 99, widget_type: "time-activity-today", position: 0, config: null },
			]);
			// All three writes run inside one transaction.
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
		});

		it("falls back to the default timezone when the timezone name is unknown", async () => {
			vi.mocked(userRepository.createUser).mockResolvedValue(99);

			await service.createUser({
				username: "sean",
				email: "sean@example.com",
				emailVerified: true,
				timezone: "Mars/Olympus",
			}, true);

			expect(timezoneRepository.getTimezoneByName).toHaveBeenCalledWith(DEFAULT_TIMEZONE_NAME);
			expect(settingsRepository.createSettings).toHaveBeenCalledWith({
				user_id: 99,
				timezone_id: 155,
				entry_fill_type: "end_time",
			});
		});

		it("throws instead of writing a dangling timezone id when the timezone table is empty", async () => {
			vi.mocked(timezoneRepository.getTimezoneByName).mockResolvedValue(null);

			await expect(
				service.createUser({
					username: "sean",
					email: "sean@example.com",
					emailVerified: true,
					timezone: "Europe/London",
				}, true),
			).rejects.toThrow(/not seeded/);

			expect(userRepository.createUser).not.toHaveBeenCalled();
		});

		const input = { username: "sean", email: "sean@example.com", emailVerified: true, timezone: "Europe/London" };

		it("skips the first-account gate entirely when configuration opens signups", async () => {
			vi.mocked(userRepository.createUser).mockResolvedValue(99);

			await service.createUser(input, true);

			expect(userRepository.lockFirstAccountGate).not.toHaveBeenCalled();
			expect(userRepository.hasAnyUser).not.toHaveBeenCalled();
		});

		it("creates the first account with signups off, checking emptiness under the lock inside the transaction", async () => {
			const order: string[] = [];
			vi.mocked(transactionManager.run).mockImplementation(async (work) => {
				order.push("begin");
				const result = await work();
				order.push("commit");
				return result;
			});
			vi.mocked(userRepository.lockFirstAccountGate).mockImplementation(async () => { order.push("lock"); });
			vi.mocked(userRepository.hasAnyUser).mockImplementation(async () => { order.push("check"); return false; });
			vi.mocked(userRepository.createUser).mockImplementation(async () => { order.push("insert"); return 99; });

			expect(await service.createUser(input, false)).toBe(99);
			expect(order).toEqual(["begin", "lock", "check", "insert", "commit"]);
		});

		it("refuses a second account with signups off, before writing anything", async () => {
			vi.mocked(userRepository.hasAnyUser).mockResolvedValue(true);

			await expect(service.createUser(input, false)).rejects.toBeInstanceOf(SignupsClosedError);

			expect(userRepository.lockFirstAccountGate).toHaveBeenCalledTimes(1);
			expect(userRepository.createUser).not.toHaveBeenCalled();
			expect(settingsRepository.createSettings).not.toHaveBeenCalled();
		});
	});

	describe("deleteAccount", () => {
		it("deletes every row the user owns, then the user, inside one transaction", async () => {
			const result = await service.deleteAccount(7);

			expect(result).toBe(true);
			expect(transactionManager.run).toHaveBeenCalledTimes(1);

			// Tag joins for the user's entries and flows, then the tags themselves.
			expect(tagRepository.deleteEntryTagsByUserId).toHaveBeenCalledWith(7);
			expect(tagRepository.deleteFlowTagsByUserId).toHaveBeenCalledWith(7);
			expect(tagRepository.deleteTagsByUserId).toHaveBeenCalledWith(7);
			// Flows and entries.
			expect(flowRepository.deleteCurrentFlow).toHaveBeenCalledWith(7);
			expect(entryRepository.deleteEntriesByUserId).toHaveBeenCalledWith(7);
			// Day records and their goal instances.
			expect(dayRecordRepository.deleteDayRecordGoalInstancesByUserId).toHaveBeenCalledWith(7);
			expect(dayRecordRepository.deleteDayRecordsByUserId).toHaveBeenCalledWith(7);
			// Goals and their children.
			expect(goalOverrideRepository.deleteOverridesByUserId).toHaveBeenCalledWith(7);
			expect(goalRepository.deleteGoalRangesByUserId).toHaveBeenCalledWith(7);
			expect(goalRepository.deleteGoalBucketsByUserId).toHaveBeenCalledWith(7);
			expect(goalRepository.deleteGoalPeriodsByUserId).toHaveBeenCalledWith(7);
			expect(goalRepository.deleteGoalsByUserId).toHaveBeenCalledWith(7);
			// Buckets, settings, and timezone history.
			expect(bucketRepository.deleteBucketsByUserId).toHaveBeenCalledWith(7);
			expect(settingsRepository.deleteSettingsByUserId).toHaveBeenCalledWith(7);
			expect(timezoneRepository.deleteTimezoneHistoryByUserId).toHaveBeenCalledWith(7);
			// API keys, email tokens, and dashboard widgets.
			expect(apiKeyRepository.deleteApiKeysByUserId).toHaveBeenCalledWith(7);
			expect(emailVerificationTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
			expect(passwordResetTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
			expect(accountDeletionTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
			expect(dashboardWidgetRepository.deleteWidgetsByUserId).toHaveBeenCalledWith(7);
			// Finally the user row itself.
			expect(userRepository.deleteUserById).toHaveBeenCalledWith(7);
		});

		it("deletes child rows before their parents", async () => {
			const order: string[] = [];
			vi.mocked(tagRepository.deleteEntryTagsByUserId).mockImplementation(async () => { order.push("entryTags"); return true; });
			vi.mocked(entryRepository.deleteEntriesByUserId).mockImplementation(async () => { order.push("entries"); return true; });
			vi.mocked(goalRepository.deleteGoalsByUserId).mockImplementation(async () => { order.push("goals"); return true; });
			vi.mocked(bucketRepository.deleteBucketsByUserId).mockImplementation(async () => { order.push("buckets"); return true; });
			vi.mocked(userRepository.deleteUserById).mockImplementation(async () => { order.push("user"); return true; });

			await service.deleteAccount(7);

			expect(order).toEqual(["entryTags", "entries", "goals", "buckets", "user"]);
		});
	});

	describe("tryLinkGoogleAccount / unlinkGoogleAccount", () => {
		it("unlinks by nulling the google id", async () => {
			vi.mocked(userRepository.updateUserGoogleId).mockResolvedValue(true);

			expect(await service.unlinkGoogleAccount(7)).toBe(true);
			expect(userRepository.updateUserGoogleId).toHaveBeenCalledWith(7, null);
		});

		const identity = {
			GoogleUserId: "g-1",
			Email: "provider@example.com",
			EmailVerified: true,
		};

		it("links a previously unseen identity to the current user", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([]);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			vi.mocked(userRepository.tryClaimGoogleId).mockResolvedValue(true);

			expect(await service.tryLinkGoogleAccount(7, identity)).toBe("linked");
			expect(userRepository.tryClaimGoogleId).toHaveBeenCalledWith(7, "g-1");
		});

		it("is a no-op when the Google id already belongs to the current user", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser({ google_id: "g-1" }),
			]);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ google_id: "g-1" }));

			expect(await service.tryLinkGoogleAccount(7, identity)).toBe("linked");
			expect(userRepository.tryClaimGoogleId).not.toHaveBeenCalled();
		});

		it("does not replace a different Google id already linked to the current user", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([]);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ google_id: "g-other" }));

			expect(await service.tryLinkGoogleAccount(7, identity)).toBe("conflict");
			expect(userRepository.tryClaimGoogleId).not.toHaveBeenCalled();
		});

		it("ignores an unverified email and checks ownership by provider id only", async () => {
			vi.mocked(userRepository.getUserByGoogleId).mockResolvedValue(null);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			vi.mocked(userRepository.tryClaimGoogleId).mockResolvedValue(true);

			expect(await service.tryLinkGoogleAccount(7, { ...identity, EmailVerified: false })).toBe("linked");
			expect(userRepository.getUserByGoogleId).toHaveBeenCalledWith("g-1");
			expect(userRepository.getUsersByEmailOrGoogleId).not.toHaveBeenCalled();
		});

		it("rejects a provider id owned by another user", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser({ id: 8, email: "other@example.com", google_id: "g-1" }),
			]);

			expect(await service.tryLinkGoogleAccount(7, identity)).toBe("conflict");
			expect(userRepository.tryClaimGoogleId).not.toHaveBeenCalled();
		});

		it("rejects a verified provider email owned by another user", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser({ id: 8, email: "provider@example.com" }),
			]);

			expect(await service.tryLinkGoogleAccount(7, identity)).toBe("conflict");
			expect(userRepository.tryClaimGoogleId).not.toHaveBeenCalled();
		});

		it("turns a concurrent provider-id claim into one controlled conflict", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([]);
			vi.mocked(userRepository.getUserById).mockImplementation(async (userId) =>
				repoUser({ id: userId, email: `${userId}@example.com` }),
			);
			let claimed = false;
			vi.mocked(userRepository.tryClaimGoogleId).mockImplementation(async () => {
				if (claimed) return false;
				claimed = true;
				return true;
			});

			const outcomes = await Promise.all([
				service.tryLinkGoogleAccount(7, identity),
				service.tryLinkGoogleAccount(8, identity),
			]);

			expect(outcomes.sort()).toEqual(["conflict", "linked"]);
		});

		it("treats a claim won concurrently by the same user as linked", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([]);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			vi.mocked(userRepository.tryClaimGoogleId).mockResolvedValue(false);
			vi.mocked(userRepository.getUserByGoogleId).mockResolvedValue(repoUser({ google_id: "g-1" }));

			expect(await service.tryLinkGoogleAccount(7, identity)).toBe("linked");
		});
	});

	describe("findOrCreateGoogleUser", () => {
		const identity = {
			GoogleUserId: "g-1",
			Email: "sean@example.com",
			EmailVerified: true,
			Username: "Sean",
		};

		it("uses the provider id rather than switching to an email-matched account", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser({ id: 8, email: "sean@example.com" }),
				repoUser({ id: 7, email: "old@example.com", google_id: "g-1" }),
			]);

			const outcome = await service.findOrCreateGoogleUser(identity, "Europe/London", false);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 7, Email: "old@example.com" });
			expect(userRepository.tryClaimGoogleId).not.toHaveBeenCalled();
		});

		it("links and signs in an existing account by verified email", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([repoUser()]);
			vi.mocked(userRepository.tryClaimGoogleId).mockResolvedValue(true);

			const outcome = await service.findOrCreateGoogleUser(identity, "Europe/London", false);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 7 });
			expect(userRepository.tryClaimGoogleId).toHaveBeenCalledWith(7, "g-1");
		});

		it("signs in when another callback wins the same email-link claim", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([repoUser()]);
			vi.mocked(userRepository.tryClaimGoogleId).mockResolvedValue(false);
			vi.mocked(userRepository.getUserByGoogleId).mockResolvedValue(repoUser({ google_id: "g-1" }));

			const outcome = await service.findOrCreateGoogleUser(identity, "Europe/London", false);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 7 });
		});

		it("returns a controlled conflict when the email account has another Google identity", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser({ google_id: "g-other" }),
			]);

			expect(await service.findOrCreateGoogleUser(identity, "Europe/London", false)).toEqual({
				Status: "identity_conflict",
			});
		});

		it("returns a controlled conflict for an unverified email already in use", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([repoUser()]);

			expect(
				await service.findOrCreateGoogleUser(
					{ ...identity, EmailVerified: false },
					"Europe/London",
					true,
				),
			).toEqual({ Status: "identity_conflict" });
			expect(userRepository.createUser).not.toHaveBeenCalled();
		});

		it("creates an account for a new identity when signups are enabled", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([]);
			vi.mocked(userRepository.createUser).mockResolvedValue(99);

			const outcome = await service.findOrCreateGoogleUser(identity, "Europe/London", true);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 99, Username: "Sean" });
			expect(userRepository.createUser).toHaveBeenCalledWith(expect.objectContaining({ google_id: "g-1" }));
		});

		it("refuses a new identity when signups are off and an account already exists", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([]);
			vi.mocked(userRepository.hasAnyUser).mockResolvedValue(true);

			expect(await service.findOrCreateGoogleUser(identity, "Europe/London", false)).toEqual({
				Status: "signups_disabled",
			});
			expect(userRepository.createUser).not.toHaveBeenCalled();
		});

		it("creates the first account for a new identity even with signups off", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([]);
			vi.mocked(userRepository.hasAnyUser).mockResolvedValue(false);
			vi.mocked(userRepository.createUser).mockResolvedValue(99);

			expect(await service.findOrCreateGoogleUser(identity, "Europe/London", false)).toMatchObject({
				Status: "ok",
				UserId: 99,
			});
		});

		it("signs in a callback that lost the first account to the same identity, with signups off", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId)
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([repoUser({ id: 8, google_id: "g-1" })]);
			vi.mocked(userRepository.hasAnyUser).mockResolvedValue(true);

			const outcome = await service.findOrCreateGoogleUser(identity, "Europe/London", false);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 8 });
			expect(userRepository.createUser).not.toHaveBeenCalled();
		});

		it("resolves a concurrent first-time signup as sign-in to the winning account", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId)
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([repoUser({ id: 8, google_id: "g-1" })]);
			vi.mocked(userRepository.createUser).mockRejectedValue(new UserIdentityConflictError());

			const outcome = await service.findOrCreateGoogleUser(identity, "Europe/London", true);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 8 });
		});
	});

	describe("unlinkAppleAccount", () => {
		it("unlinks by nulling the apple id", async () => {
			vi.mocked(userRepository.updateUserAppleId).mockResolvedValue(true);

			expect(await service.unlinkAppleAccount(7)).toBe(true);
			expect(userRepository.updateUserAppleId).toHaveBeenCalledWith(7, null);
		});
	});

	describe("tryLinkAppleAccount", () => {
		const identity = {
			AppleUserId: "a-1",
			Email: "provider@example.com",
			EmailVerified: true,
			IsPrivateEmail: false,
		};

		it("links when the apple id is unclaimed", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([]);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			vi.mocked(userRepository.tryClaimAppleId).mockResolvedValue(true);

			expect(await service.tryLinkAppleAccount(7, identity)).toBe("linked");
			expect(userRepository.tryClaimAppleId).toHaveBeenCalledWith(7, "a-1");
		});

		it("is a no-op when the apple id already belongs to this user", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([repoUser({ apple_id: "a-1" })]);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ apple_id: "a-1" }));

			expect(await service.tryLinkAppleAccount(7, identity)).toBe("linked");
			expect(userRepository.tryClaimAppleId).not.toHaveBeenCalled();
		});

		it("refuses when the apple id belongs to a different user", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([
				repoUser({ id: 8, apple_id: "a-1" }),
			]);

			expect(await service.tryLinkAppleAccount(7, identity)).toBe("conflict");
			expect(userRepository.tryClaimAppleId).not.toHaveBeenCalled();
		});

		it("refuses when the verified Apple email belongs to a different user", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([
				repoUser({ id: 8, email: "provider@example.com" }),
			]);

			expect(await service.tryLinkAppleAccount(7, identity)).toBe("conflict");
		});

		it("treats a claim won concurrently by the same user as linked", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([]);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			vi.mocked(userRepository.tryClaimAppleId).mockResolvedValue(false);
			vi.mocked(userRepository.getUserByAppleId).mockResolvedValue(repoUser({ apple_id: "a-1" }));

			expect(await service.tryLinkAppleAccount(7, identity)).toBe("linked");
		});
	});

	describe("findOrCreateAppleUser", () => {
		const identity = {
			AppleUserId: "a-1",
			Email: "sean@example.com" as string | null,
			EmailVerified: true,
			IsPrivateEmail: false,
		};

		it("logs in the user matched by apple id", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([
				repoUser({ id: 8, email: "other@example.com" }),
				repoUser({ apple_id: "a-1" }),
			]);

			const outcome = await service.findOrCreateAppleUser(identity, undefined, "Europe/London", false);

			expect(outcome).toEqual({
				Status: "ok",
				UserId: 7,
				Username: "sean",
				Email: "sean@example.com",
				EmailVerified: true,
			});
			expect(userRepository.tryClaimAppleId).not.toHaveBeenCalled();
			expect(userRepository.createUser).not.toHaveBeenCalled();
		});

		it("logs in by email match and persists the apple id", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([repoUser()]);
			vi.mocked(userRepository.tryClaimAppleId).mockResolvedValue(true);

			const outcome = await service.findOrCreateAppleUser(identity, undefined, "Europe/London", false);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 7 });
			expect(userRepository.tryClaimAppleId).toHaveBeenCalledWith(7, "a-1");
		});

		it("returns a controlled conflict for an unverified email already in use", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([repoUser()]);

			expect(
				await service.findOrCreateAppleUser(
					{ ...identity, EmailVerified: false },
					undefined,
					"Europe/London",
					true,
				),
			).toEqual({ Status: "identity_conflict" });
			expect(userRepository.createUser).not.toHaveBeenCalled();
		});

		it("signs in when another callback wins the same email-link claim", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([repoUser()]);
			vi.mocked(userRepository.tryClaimAppleId).mockResolvedValue(false);
			vi.mocked(userRepository.getUserByAppleId).mockResolvedValue(repoUser({ apple_id: "a-1" }));

			const outcome = await service.findOrCreateAppleUser(identity, undefined, "Europe/London", false);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 7 });
		});

		it("looks up by apple id only when the token has no email", async () => {
			vi.mocked(userRepository.getUserByAppleId).mockResolvedValue(repoUser({ apple_id: "a-1" }));

			const outcome = await service.findOrCreateAppleUser(
				{ ...identity, Email: null },
				undefined,
				"Europe/London",
				true,
			);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 7 });
			expect(userRepository.getUsersByEmailOrAppleId).not.toHaveBeenCalled();
		});

		it("refuses to sign up when signups are off and an account already exists", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([]);
			vi.mocked(userRepository.hasAnyUser).mockResolvedValue(true);

			expect(await service.findOrCreateAppleUser(identity, "Sean L", "Europe/London", false)).toEqual({
				Status: "signups_disabled",
			});
			expect(userRepository.createUser).not.toHaveBeenCalled();
		});

		it("signs in a callback that lost the first account to the same identity, with signups off", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId)
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([repoUser({ id: 8, apple_id: identity.AppleUserId })]);
			vi.mocked(userRepository.hasAnyUser).mockResolvedValue(true);

			const outcome = await service.findOrCreateAppleUser(identity, "Sean L", "Europe/London", false);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 8 });
			expect(userRepository.createUser).not.toHaveBeenCalled();
		});

		it("refuses to sign up when the token has no email", async () => {
			vi.mocked(userRepository.getUserByAppleId).mockResolvedValue(null);

			expect(
				await service.findOrCreateAppleUser({ ...identity, Email: null }, "Sean L", "Europe/London", true),
			).toEqual({ Status: "email_missing" });
		});

		it("signs up with the provided full name", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([]);
			vi.mocked(userRepository.createUser).mockResolvedValue(99);
			vi.mocked(timezoneRepository.getTimezoneByName).mockResolvedValue({ id: 42, name: "Europe/London" });

			const outcome = await service.findOrCreateAppleUser(identity, " Sean L ", "Europe/London", true);

			expect(outcome).toEqual({
				Status: "ok",
				UserId: 99,
				Username: "Sean L",
				Email: "sean@example.com",
				EmailVerified: true,
			});
			expect(userRepository.createUser).toHaveBeenCalledWith({
				username: "Sean L",
				email: "sean@example.com",
				password: undefined,
				google_id: undefined,
				apple_id: "a-1",
				email_verified: true,
			});
		});

		it("falls back to the email local part when no name is provided", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([]);
			vi.mocked(userRepository.createUser).mockResolvedValue(99);

			const outcome = await service.findOrCreateAppleUser(
				{ ...identity, Email: "relay-handle@privaterelay.appleid.com" },
				undefined,
				"Europe/London",
				true,
			);

			expect(outcome).toMatchObject({ Status: "ok", Username: "relay-handle" });
		});

		it("resolves a concurrent first-time signup as sign-in to the winning account", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId)
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([repoUser({ id: 8, apple_id: "a-1" })]);
			vi.mocked(userRepository.createUser).mockRejectedValue(new UserIdentityConflictError());

			const outcome = await service.findOrCreateAppleUser(identity, "Sean", "Europe/London", true);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 8 });
		});
	});

	describe("purgeStaleUnverifiedAccounts", () => {
		/** Every account the scan hands back is still eligible when re-checked. */
		function allStillEligible() {
			vi.mocked(userRepository.lockPurgeableUnverifiedUser).mockResolvedValue(true);
		}

		it("asks for accounts created before the window, oldest first, a batch at a time", async () => {
			vi.mocked(userRepository.getPurgeableUnverifiedUserIds).mockResolvedValue([]);

			await service.purgeStaleUnverifiedAccounts();

			// The window boundary: seven days before now, not now.
			expect(userRepository.getPurgeableUnverifiedUserIds).toHaveBeenCalledWith(
				NOW - UNVERIFIED_ACCOUNT_LIFETIME_MS,
				PURGE_BATCH_LIMIT,
			);
		});

		it("uses a caller-supplied window in place of the default", async () => {
			vi.mocked(userRepository.getPurgeableUnverifiedUserIds).mockResolvedValue([]);

			await service.purgeStaleUnverifiedAccounts(3 * 24 * 60 * 60 * 1000);

			expect(userRepository.getPurgeableUnverifiedUserIds).toHaveBeenCalledWith(
				NOW - 3 * 24 * 60 * 60 * 1000,
				PURGE_BATCH_LIMIT,
			);
		});

		it("deletes nothing and opens no transaction when no account is stale", async () => {
			vi.mocked(userRepository.getPurgeableUnverifiedUserIds).mockResolvedValue([]);

			expect(await service.purgeStaleUnverifiedAccounts()).toBe(0);
			expect(transactionManager.run).not.toHaveBeenCalled();
			expect(userRepository.deleteUserById).not.toHaveBeenCalled();
		});

		it("clears every table the account owns, exactly as deleteAccount does", async () => {
			vi.mocked(userRepository.getPurgeableUnverifiedUserIds).mockResolvedValue([7]);
			allStillEligible();

			expect(await service.purgeStaleUnverifiedAccounts()).toBe(1);

			// The same twenty-one calls deleteAccount makes — a purged account
			// must not leave rows behind that a user-initiated deletion clears.
			expect(tagRepository.deleteEntryTagsByUserId).toHaveBeenCalledWith(7);
			expect(tagRepository.deleteFlowTagsByUserId).toHaveBeenCalledWith(7);
			expect(tagRepository.deleteTagsByUserId).toHaveBeenCalledWith(7);
			expect(flowRepository.deleteCurrentFlow).toHaveBeenCalledWith(7);
			expect(entryRepository.deleteEntriesByUserId).toHaveBeenCalledWith(7);
			expect(dayRecordRepository.deleteDayRecordGoalInstancesByUserId).toHaveBeenCalledWith(7);
			expect(dayRecordRepository.deleteDayRecordsByUserId).toHaveBeenCalledWith(7);
			expect(goalOverrideRepository.deleteOverridesByUserId).toHaveBeenCalledWith(7);
			expect(goalRepository.deleteGoalRangesByUserId).toHaveBeenCalledWith(7);
			expect(goalRepository.deleteGoalBucketsByUserId).toHaveBeenCalledWith(7);
			expect(goalRepository.deleteGoalPeriodsByUserId).toHaveBeenCalledWith(7);
			expect(goalRepository.deleteGoalsByUserId).toHaveBeenCalledWith(7);
			expect(bucketRepository.deleteBucketsByUserId).toHaveBeenCalledWith(7);
			expect(settingsRepository.deleteSettingsByUserId).toHaveBeenCalledWith(7);
			expect(timezoneRepository.deleteTimezoneHistoryByUserId).toHaveBeenCalledWith(7);
			expect(apiKeyRepository.deleteApiKeysByUserId).toHaveBeenCalledWith(7);
			expect(emailVerificationTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
			expect(passwordResetTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
			expect(accountDeletionTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
			expect(dashboardWidgetRepository.deleteWidgetsByUserId).toHaveBeenCalledWith(7);
			expect(userRepository.deleteUserById).toHaveBeenCalledWith(7);
		});

		it("gives each account its own transaction, so one failure keeps the rest", async () => {
			vi.mocked(userRepository.getPurgeableUnverifiedUserIds).mockResolvedValue([7, 8, 9]);
			allStillEligible();

			expect(await service.purgeStaleUnverifiedAccounts()).toBe(3);

			expect(transactionManager.run).toHaveBeenCalledTimes(3);
			expect(userRepository.deleteUserById).toHaveBeenCalledTimes(3);
		});

		it("locks and re-checks each account before touching a single row of it", async () => {
			const order: string[] = [];
			vi.mocked(userRepository.getPurgeableUnverifiedUserIds).mockResolvedValue([7]);
			vi.mocked(userRepository.lockPurgeableUnverifiedUser).mockImplementation(async () => {
				order.push("lock");
				return true;
			});
			vi.mocked(tagRepository.deleteEntryTagsByUserId).mockImplementation(async () => {
				order.push("firstDelete");
				return true;
			});

			await service.purgeStaleUnverifiedAccounts();

			expect(order).toEqual(["lock", "firstDelete"]);
			expect(userRepository.lockPurgeableUnverifiedUser).toHaveBeenCalledWith(
				7,
				NOW - UNVERIFIED_ACCOUNT_LIFETIME_MS,
			);
		});

		it("leaves an account that verified between the scan and the delete alone", async () => {
			// The re-check under the row lock is the whole defence against a user
			// who confirms their email in the seconds the sweep is running.
			vi.mocked(userRepository.getPurgeableUnverifiedUserIds).mockResolvedValue([7]);
			vi.mocked(userRepository.lockPurgeableUnverifiedUser).mockResolvedValue(false);

			expect(await service.purgeStaleUnverifiedAccounts()).toBe(0);

			expect(userRepository.deleteUserById).not.toHaveBeenCalled();
			expect(settingsRepository.deleteSettingsByUserId).not.toHaveBeenCalled();
			expect(dashboardWidgetRepository.deleteWidgetsByUserId).not.toHaveBeenCalled();
		});

		it("counts only the accounts it actually deleted", async () => {
			vi.mocked(userRepository.getPurgeableUnverifiedUserIds).mockResolvedValue([7, 8, 9]);
			vi.mocked(userRepository.lockPurgeableUnverifiedUser)
				.mockResolvedValueOnce(true)
				.mockResolvedValueOnce(false)
				.mockResolvedValueOnce(true);

			expect(await service.purgeStaleUnverifiedAccounts()).toBe(2);

			expect(userRepository.deleteUserById).toHaveBeenCalledTimes(2);
			expect(userRepository.deleteUserById).not.toHaveBeenCalledWith(8);
		});
	});

});
