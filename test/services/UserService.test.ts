import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { UserService } from "~~/app/utils/server/services/UserService";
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
	mockOAuthRepository,
	mockEmailVerificationTokenRepository,
	mockPasswordResetTokenRepository,
	mockAccountDeletionTokenRepository,
	mockEmailChangeRequestRepository,
	mockTransactionManager,

	mockBillingService,
	mockRateLimitService,
	mockBrowserTriggerRepository,
	mockAppleTokenService,
	mockClientAuthorizationCodeRepository,
} from "../helpers/mocks";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import { UserIdentityConflictError } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import {
	SignupsClosedError,
	AccountBillingUnconfirmedError,
	AccountStillSubscribedError,
	InvalidAccountDeletionTokenError,
} from "~~/app/utils/server/services/interfaces/IUserService";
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
import type { IBillingService } from "~~/app/utils/server/services/interfaces/IBillingService";
import type { IRateLimitService } from "~~/app/utils/server/services/interfaces/IRateLimitService";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { User as RepositoryUser } from "~~/shared/types/repository/User";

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
	let oauthRepository: ReturnType<typeof mockOAuthRepository>;
	let emailVerificationTokenRepository: IEmailVerificationTokenRepository;
	let passwordResetTokenRepository: IPasswordResetTokenRepository;
	let accountDeletionTokenRepository: IAccountDeletionTokenRepository;
	let emailChangeRequestRepository: ReturnType<typeof mockEmailChangeRequestRepository>;
	let browserTriggerRepository: ReturnType<typeof mockBrowserTriggerRepository>;
	let appleTokenService: ReturnType<typeof mockAppleTokenService>;
	let clientAuthorizationCodeRepository: ReturnType<typeof mockClientAuthorizationCodeRepository>;
	let billingService: IBillingService;
	let rateLimitService: IRateLimitService;
	let transactionManager: ITransactionManager;
	let service: UserService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-06-13T12:00:00.000Z"));
		userRepository = mockUserRepository();
		timezoneRepository = mockTimezoneRepository();
		vi.mocked(timezoneRepository.getTimezoneByName).mockImplementation(async (name) => {
			if (name === DEFAULT_TIMEZONE_NAME) return { id: 155, name };
			if (name === "Europe/London") return { id: 42, name };
			return null;
		});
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
		oauthRepository = mockOAuthRepository();
		emailVerificationTokenRepository = mockEmailVerificationTokenRepository();
		passwordResetTokenRepository = mockPasswordResetTokenRepository();
		accountDeletionTokenRepository = mockAccountDeletionTokenRepository();
		emailChangeRequestRepository = mockEmailChangeRequestRepository();
		browserTriggerRepository = mockBrowserTriggerRepository();
		appleTokenService = mockAppleTokenService();
		clientAuthorizationCodeRepository = mockClientAuthorizationCodeRepository();
		billingService = mockBillingService();
		rateLimitService = mockRateLimitService();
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
			oauthRepository,
			emailVerificationTokenRepository,
			passwordResetTokenRepository,
			accountDeletionTokenRepository,
			emailChangeRequestRepository,
			browserTriggerRepository,
			clientAuthorizationCodeRepository,
			appleTokenService,
			billingService,
			rateLimitService,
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
		subscription_status: null,
		paid_through: null,
		billing_customer_id: null,
		billing_subscription_id: null,
		billing_subscription_created_at: null,
		subscription_cancels_at: null,
		subscription_resumes_at: null,
		subscription_updated_at: null,
		complimentary_since: 1_700_000_000_000,
		complimentary_until: 1_900_000_000_000,
		complimentary_reason: "Existing account at billing launch",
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
		SubscriptionStatus: null,
		PaidThrough: null,
		BillingCustomerId: null,
		BillingSubscriptionId: null,
		BillingSubscriptionCreatedAt: null,
		SubscriptionCancelsAt: null,
		SubscriptionResumesAt: null,
		SubscriptionUpdatedAt: null,
		ComplimentarySince: 1_700_000_000_000,
		ComplimentaryUntil: 1_900_000_000_000,
		ComplimentaryReason: "Existing account at billing launch",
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

		it("normalizes the address before lookup and skips blank input", async () => {
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser());

			expect(await service.getUserByEmail("  Sean@Example.COM  ")).toEqual(expectedServiceUser);
			expect(userRepository.getUserByEmail).toHaveBeenCalledWith("sean@example.com");

			vi.mocked(userRepository.getUserByEmail).mockClear();
			expect(await service.getUserByEmail("   ")).toBeNull();
			expect(userRepository.getUserByEmail).not.toHaveBeenCalled();
		});
	});

	describe("getUsersByEmail", () => {
		it("normalizes the address and returns all matching accounts, or empty for blank input", async () => {
			vi.mocked(userRepository.getUsersByEmail).mockResolvedValue([
				repoUser({ id: 7, email: "Sean@example.com" }),
				repoUser({ id: 8, email: "sean@example.com" }),
			]);

			const result = await service.getUsersByEmail("  SEAN@EXAMPLE.COM ");
			expect(userRepository.getUsersByEmail).toHaveBeenCalledWith("sean@example.com");
			expect(result.map((u) => u.Id)).toEqual([7, 8]);

			vi.mocked(userRepository.getUsersByEmail).mockClear();
			expect(await service.getUsersByEmail("   ")).toEqual([]);
			expect(userRepository.getUsersByEmail).not.toHaveBeenCalled();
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
			vi.mocked(userRepository.getAccountStateByUserId).mockResolvedValue({ suspended_until: null });

			expect(await service.getActiveSuspension(7)).toBeNull();
		});

		it("returns the expiry while the suspension is still running", async () => {
			const until = Date.now() + 60_000;
			vi.mocked(userRepository.getAccountStateByUserId).mockResolvedValue({ suspended_until: until });

			expect(await service.getActiveSuspension(7)).toBe(until);
		});

		// The column is left in place as a record of what happened, so a stale
		// value must not keep locking the account out.
		it("returns null once the suspension has lapsed", async () => {
			vi.mocked(userRepository.getAccountStateByUserId).mockResolvedValue({ suspended_until: Date.now() - 1 });

			expect(await service.getActiveSuspension(7)).toBeNull();
		});

		it("returns null when there is no such account", async () => {
			vi.mocked(userRepository.getAccountStateByUserId).mockResolvedValue(null);

			expect(await service.getActiveSuspension(7)).toBeNull();
		});
	});

	describe("changePassword (#287, ACC-4)", () => {
		it("swaps the hash only while it is still the verified one, and cancels reset links, under the auth-token lock", async () => {
			vi.mocked(userRepository.changePassword).mockResolvedValue(5);
			vi.mocked(transactionManager.run).mockImplementation(async (work) => {
				const value = await work();
				expect(userRepository.lockUserAuthTokens).toHaveBeenCalledWith(7);
				expect(userRepository.changePassword).toHaveBeenCalledWith(7, "old-hash", "new-hash");
				expect(passwordResetTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
				return value;
			});

			expect(await service.changePassword(7, "old-hash", "new-hash")).toBe(5);
			expect(transactionManager.run).toHaveBeenCalledTimes(1);
		});

		it("returns null and leaves reset links alone when the password changed meanwhile", async () => {
			vi.mocked(userRepository.changePassword).mockResolvedValue(null);

			expect(await service.changePassword(7, "old-hash", "new-hash")).toBeNull();
			expect(passwordResetTokenRepository.deleteTokensByUserId).not.toHaveBeenCalled();
		});
	});

	describe("getAccountAccess", () => {
		// What tells a deleted account's leftover session from a live one.
		it("reports an account that no longer exists", async () => {
			vi.mocked(userRepository.getAccountStateByUserId).mockResolvedValue(null);

			expect(await service.getAccountAccess(7)).toEqual({ Exists: false });
		});

		it("reports a live account with its running suspension", async () => {
			const until = Date.now() + 60_000;
			vi.mocked(userRepository.getAccountStateByUserId).mockResolvedValue({ suspended_until: until, session_version: 3 });

			expect(await service.getAccountAccess(7)).toEqual({ Exists: true, SuspendedUntil: until, SessionVersion: 3 });
		});

		it("reports a lapsed suspension as none", async () => {
			vi.mocked(userRepository.getAccountStateByUserId).mockResolvedValue({ suspended_until: Date.now() - 1, session_version: 0 });

			expect(await service.getAccountAccess(7)).toEqual({ Exists: true, SuspendedUntil: null, SessionVersion: 0 });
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

		it.each([undefined, null, "", "  ", "Mars/Olympus", "+05:30"])("uses the default timezone when the client sends %j", async (timezone) => {
			vi.mocked(userRepository.createUser).mockResolvedValue(99);

			await service.createUser({
				username: "sean",
				email: "sean@example.com",
				emailVerified: true,
				timezone,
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

		it("normalizes email on createUser and refuses when a case-variant account already exists", async () => {
			vi.mocked(userRepository.createUser).mockResolvedValue(99);

			await service.createUser({ ...input, email: "  Sean@Example.COM  " }, true);
			expect(userRepository.createUser).toHaveBeenCalledWith(expect.objectContaining({
				email: "sean@example.com",
			}));

			vi.mocked(userRepository.createUser).mockClear();
			vi.mocked(userRepository.getUserByEmail).mockResolvedValue(repoUser({ email: "Sean@Example.com" }));
			await expect(service.createUser({ ...input, email: "sean@example.com" }, true)).rejects.toBeInstanceOf(UserIdentityConflictError);
			expect(userRepository.createUser).not.toHaveBeenCalled();
		});
	});

	describe("deleteAccount", () => {
		it("deletes every row the user owns, then the user, inside one transaction", async () => {
			const result = await service.deleteAccount(7);

			expect(result).toEqual({ AppleAccessRemains: false });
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
			expect(oauthRepository.deleteAllByUserId).toHaveBeenCalledWith(7);
			expect(emailVerificationTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
			expect(passwordResetTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
			expect(emailChangeRequestRepository.deleteRequestsByUserId).toHaveBeenCalledWith(7);
			expect(accountDeletionTokenRepository.deleteTokensByUserId).toHaveBeenCalledWith(7);
			expect(dashboardWidgetRepository.deleteWidgetsByUserId).toHaveBeenCalledWith(7);
			// Synced browser triggers and pending extension sign-in codes.
			expect(browserTriggerRepository.deleteTriggersByUserId).toHaveBeenCalledWith(7);
			expect(clientAuthorizationCodeRepository.deleteCodesByUserId).toHaveBeenCalledWith(7);
			// Finally the user row itself.
			expect(userRepository.deleteUserById).toHaveBeenCalledWith(7);
		});

		// The violation log is not linked to users, so nothing cascades to it
		// (SEC-15, INT-5): its rows naming the account go with the account, and
		// the limiters' counters are cleared once the account is gone.
		it("forgets the account's rate-limit records by id and email", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			const order: string[] = [];
			vi.mocked(rateLimitService.deleteAccountViolations).mockImplementation(async () => { order.push("violations"); });
			vi.mocked(userRepository.deleteUserById).mockImplementation(async () => { order.push("user"); return true; });
			vi.mocked(transactionManager.run).mockImplementation(async (work) => {
				const result = await work();
				order.push("commit");
				return result;
			});
			vi.mocked(rateLimitService.clearAccountLimits).mockImplementation(async () => { order.push("counters"); });

			expect(await service.deleteAccount(7)).toEqual({ AppleAccessRemains: false });
			expect(transactionManager.run).toHaveBeenCalledWith(expect.any(Function), 7);

			expect(rateLimitService.deleteAccountViolations).toHaveBeenCalledWith(7, "sean@example.com");
			expect(rateLimitService.clearAccountLimits).toHaveBeenCalledWith(7, "sean@example.com");
			expect(order).toEqual(["violations", "user", "commit", "counters"]);
		});

		describe("and the account's Sign in with Apple tokens", () => {
			const stored = [{ id: 1, user_id: 7, client_id: "net.timehex.app", sealed_token: "v1.sealed" }];

			it("takes them with the account and revokes them only once it is gone", async () => {
				vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ apple_id: "a-1" }));
				vi.mocked(appleTokenService.takeTokens).mockResolvedValue(stored);
				const order: string[] = [];
				vi.mocked(transactionManager.run).mockImplementation(async (work) => {
					const result = await work();
					order.push("commit");
					return result;
				});
				vi.mocked(appleTokenService.revokeTokens).mockImplementation(async () => { order.push("revoke"); return true; });

				expect(await service.deleteAccount(7)).toEqual({ AppleAccessRemains: false });

				expect(appleTokenService.takeTokens).toHaveBeenCalledWith(7);
				expect(appleTokenService.revokeTokens).toHaveBeenCalledWith(stored);
				expect(order).toEqual(["commit", "revoke"]);
			});

			it("reports that access remains when a linked account's token was not revoked", async () => {
				vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ apple_id: "a-1" }));
				vi.mocked(appleTokenService.takeTokens).mockResolvedValue(stored);
				vi.mocked(appleTokenService.revokeTokens).mockResolvedValue(false);

				expect(await service.deleteAccount(7)).toEqual({ AppleAccessRemains: true });
				expect(userRepository.deleteUserById).toHaveBeenCalledWith(7);
			});

			it("revokes nothing when the deletion rolls back", async () => {
				vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ apple_id: "a-1" }));
				vi.mocked(appleTokenService.takeTokens).mockResolvedValue(stored);
				vi.mocked(userRepository.deleteUserById).mockRejectedValue(new Error("foreign key"));

				await expect(service.deleteAccount(7)).rejects.toThrow("foreign key");
				expect(appleTokenService.revokeTokens).not.toHaveBeenCalled();
			});
		});

		it("leaves the counters alone when the deletion rolls back", async () => {
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser());
			vi.mocked(userRepository.deleteUserById).mockRejectedValue(new Error("foreign key"));

			await expect(service.deleteAccount(7)).rejects.toThrow("foreign key");
			expect(rateLimitService.clearAccountLimits).not.toHaveBeenCalled();
		});

		// A dashboard save replaces the layout under this lock; deleting
		// without it could miss widgets the save inserted meanwhile and then
		// fail on their foreign key to the user row.
		it("takes the dashboard lock before deleting the widgets", async () => {
			const order: string[] = [];
			vi.mocked(dashboardWidgetRepository.lockUserDashboard).mockImplementation(async () => { order.push("lock"); });
			vi.mocked(dashboardWidgetRepository.deleteWidgetsByUserId).mockImplementation(async () => { order.push("widgets"); return true; });

			await service.deleteAccount(7);

			expect(dashboardWidgetRepository.lockUserDashboard).toHaveBeenCalledWith(7);
			expect(order).toEqual(["lock", "widgets"]);
		});

		// A synced-trigger create inserts under this lock, for the same reason.
		it("takes the trigger lock before deleting the triggers", async () => {
			const order: string[] = [];
			vi.mocked(browserTriggerRepository.lockUserTriggers).mockImplementation(async () => { order.push("lock"); });
			vi.mocked(browserTriggerRepository.deleteTriggersByUserId).mockImplementation(async () => { order.push("triggers"); });

			await service.deleteAccount(7);

			expect(browserTriggerRepository.lockUserTriggers).toHaveBeenCalledWith(7);
			expect(order).toEqual(["lock", "triggers"]);
		});

		it("refuses while the billing provider will charge the account again", async () => {
			vi.mocked(billingService.clearForDeletion).mockResolvedValue({ Status: "still_billing" });

			await expect(service.deleteAccount(7)).rejects.toBeInstanceOf(AccountStillSubscribedError);

			expect(billingService.clearForDeletion).toHaveBeenCalledWith(7);
			expect(transactionManager.run).not.toHaveBeenCalled();
			expect(userRepository.deleteUserById).not.toHaveBeenCalled();
		});

		it("deletes nothing when the provider cannot confirm that it will not charge", async () => {
			vi.mocked(billingService.clearForDeletion).mockResolvedValue({ Status: "unconfirmed" });

			await expect(service.deleteAccount(7)).rejects.toBeInstanceOf(AccountBillingUnconfirmedError);

			expect(transactionManager.run).not.toHaveBeenCalled();
		});

		it("rolls back when a checkout or a webhook changed the billing state after the check", async () => {
			const snapshot = { CustomerId: null, SubscriptionId: null, CheckoutCustomerId: null, CheckoutTransactionId: null, UpdatedAt: null };
			vi.mocked(billingService.clearForDeletion).mockResolvedValue({ Status: "clear", Snapshot: snapshot });
			vi.mocked(billingService.isClearanceCurrent).mockResolvedValue(false);

			await expect(service.deleteAccount(7)).rejects.toBeInstanceOf(AccountBillingUnconfirmedError);

			expect(billingService.isClearanceCurrent).toHaveBeenCalledWith(7, snapshot);
			expect(userRepository.deleteUserById).not.toHaveBeenCalled();
		});

		it("deletes an account the provider will not charge again, however far it is paid through", async () => {
			vi.mocked(billingService.clearForDeletion).mockResolvedValue({ Status: "clear", Snapshot: null });

			expect(await service.deleteAccount(7)).toEqual({ AppleAccessRemains: false });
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

		it("locks the cache, the settings row, the running flow and auth tokens before deleting tag rows", async () => {
			const order: string[] = [];
			vi.mocked(dayRecordRepository.lockUserCache).mockImplementation(async () => { order.push("cache"); });
			vi.mocked(settingsRepository.getSettingsByUserIdForUpdate).mockImplementation(async () => { order.push("settings"); return null; });
			vi.mocked(flowRepository.getCurrentFlowForUpdate).mockImplementation(async () => { order.push("flow"); return null; });
			vi.mocked(userRepository.lockUserAuthTokens).mockImplementation(async () => { order.push("authTokens"); });
			vi.mocked(tagRepository.deleteEntryTagsByUserId).mockImplementation(async () => { order.push("entryTags"); return true; });
			vi.mocked(tagRepository.deleteFlowTagsByUserId).mockImplementation(async () => { order.push("flowTags"); return true; });

			await service.deleteAccount(7);

			expect(order).toEqual(["cache", "settings", "flow", "authTokens", "entryTags", "flowTags"]);
		});

		it("deletes the account when a valid active deletionToken is provided and verified after locking", async () => {
			const now = Math.floor(Date.now() / 1000);
			const order: string[] = [];
			vi.mocked(userRepository.lockUserAuthTokens).mockImplementation(async () => { order.push("authTokens"); });
			vi.mocked(accountDeletionTokenRepository.getTokenByToken).mockImplementation(async (token) => {
				order.push(`check:${token}`);
				return {
					id: 1,
					user_id: 7,
					token,
					expires_at: now + 300,
					created_at: now - 10,
					active: true,
				};
			});
			vi.mocked(tagRepository.deleteEntryTagsByUserId).mockImplementation(async () => { order.push("delete"); return true; });

			const result = await service.deleteAccount(7, { deletionToken: "  valid-code-123  " });

			expect(result).toEqual({ AppleAccessRemains: false });
			expect(order).toEqual(["authTokens", "check:valid-code-123", "delete"]);
			expect(accountDeletionTokenRepository.getTokenByToken).toHaveBeenCalledWith("valid-code-123");
			expect(userRepository.deleteUserById).toHaveBeenCalledWith(7);
		});

		it("refuses deletion without deleting rows when deletionToken is missing, expired, or belongs to another user", async () => {
			const now = Math.floor(Date.now() / 1000);

			vi.mocked(accountDeletionTokenRepository.getTokenByToken).mockResolvedValueOnce(null);
			await expect(service.deleteAccount(7, { deletionToken: "missing-code" }))
				.rejects.toBeInstanceOf(InvalidAccountDeletionTokenError);

			vi.mocked(accountDeletionTokenRepository.getTokenByToken).mockResolvedValueOnce({
				id: 2,
				user_id: 8,
				token: "other-users-code",
				expires_at: now + 300,
				created_at: now - 10,
				active: true,
			});
			await expect(service.deleteAccount(7, { deletionToken: "other-users-code" }))
				.rejects.toBeInstanceOf(InvalidAccountDeletionTokenError);

			vi.mocked(accountDeletionTokenRepository.getTokenByToken).mockResolvedValueOnce({
				id: 3,
				user_id: 7,
				token: "expired-code",
				expires_at: now,
				created_at: now - 600,
				active: true,
			});
			await expect(service.deleteAccount(7, { deletionToken: "expired-code" }))
				.rejects.toBeInstanceOf(InvalidAccountDeletionTokenError);

			expect(tagRepository.deleteEntryTagsByUserId).not.toHaveBeenCalled();
			expect(userRepository.deleteUserById).not.toHaveBeenCalled();
		});
	});

	describe("tryLinkGoogleAccount / unlinkGoogleAccount", () => {
		it("unlinks atomically when another sign-in method remains", async () => {
			vi.mocked(userRepository.unlinkGoogleIdIfOtherMethodExists).mockResolvedValue(true);

			expect(await service.unlinkGoogleAccount(7)).toBe("unlinked");
			expect(userRepository.unlinkGoogleIdIfOtherMethodExists).toHaveBeenCalledWith(7);
			expect(userRepository.getUserById).not.toHaveBeenCalled();
		});

		it("reports already_unlinked when Google is not linked", async () => {
			vi.mocked(userRepository.unlinkGoogleIdIfOtherMethodExists).mockResolvedValue(false);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ google_id: null }));

			expect(await service.unlinkGoogleAccount(7)).toBe("already_unlinked");
		});

		it("reports only_method when Google is still linked and no other method remains", async () => {
			vi.mocked(userRepository.unlinkGoogleIdIfOtherMethodExists).mockResolvedValue(false);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ password: null, google_id: "g-1", apple_id: null }));

			expect(await service.unlinkGoogleAccount(7)).toBe("only_method");
		});

		it("reports not_found when the account no longer exists", async () => {
			vi.mocked(userRepository.unlinkGoogleIdIfOtherMethodExists).mockResolvedValue(false);
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.unlinkGoogleAccount(7)).toBe("not_found");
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

			expect(await service.tryLinkGoogleAccount(7, identity, 3)).toBe("linked");
			// Only while the account is still at the asking session's version (#287).
			expect(userRepository.tryClaimGoogleId).toHaveBeenCalledWith(7, "g-1", undefined, 3);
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
			// The email link re-checks the address and its verification as it writes.
			expect(userRepository.tryClaimGoogleId).toHaveBeenCalledWith(7, "g-1", "sean@example.com");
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

		// Hackathon security review S2 (account pre-hijacking): someone signs up
		// first with the victim's address and a password of their own; the
		// address is never verified. The real owner's later Google sign-in must
		// not land in that account.
		it("refuses to merge a verified Google email into an account whose own address is unverified", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser({ email_verified: false, password: "squatter-knows-this-hash" }),
			]);

			const outcome = await service.findOrCreateGoogleUser(identity, "Europe/London", true);

			expect(outcome).toEqual({ Status: "unverified_account" });
			expect(userRepository.tryClaimGoogleId).not.toHaveBeenCalled();
			expect(userRepository.createUser).not.toHaveBeenCalled();
		});

		it("still signs in an unverified account already linked to this Google identity", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser({ email_verified: false, google_id: "g-1" }),
			]);

			const outcome = await service.findOrCreateGoogleUser(identity, "Europe/London", false);

			expect(outcome).toMatchObject({ Status: "ok", UserId: 7, EmailVerified: false });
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
		it("unlinks atomically when another sign-in method remains", async () => {
			vi.mocked(userRepository.unlinkAppleIdIfOtherMethodExists).mockResolvedValue(true);

			const stored = [{ id: 1, user_id: 7, client_id: "net.timehex.web", sealed_token: "v1.sealed" }];
			vi.mocked(appleTokenService.takeTokens).mockResolvedValue(stored);

			expect(await service.unlinkAppleAccount(7)).toBe("unlinked");
			// Even though Apple did not accept it here (the mock answers false).
			expect(appleTokenService.revokeTokens).toHaveBeenCalledWith(stored);
			expect(userRepository.lockUserAuthTokens).toHaveBeenCalledWith(7);
			expect(userRepository.unlinkAppleIdIfOtherMethodExists).toHaveBeenCalledWith(7);
			expect(userRepository.getUserById).not.toHaveBeenCalled();
		});

		it("reports already_unlinked when Apple is not linked", async () => {
			vi.mocked(userRepository.unlinkAppleIdIfOtherMethodExists).mockResolvedValue(false);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ apple_id: null }));

			expect(await service.unlinkAppleAccount(7)).toBe("already_unlinked");
		});

		it("reports only_method when Apple is still linked and no other method remains", async () => {
			vi.mocked(userRepository.unlinkAppleIdIfOtherMethodExists).mockResolvedValue(false);
			vi.mocked(userRepository.getUserById).mockResolvedValue(repoUser({ password: null, google_id: null, apple_id: "a-1" }));

			expect(await service.unlinkAppleAccount(7)).toBe("only_method");
			expect(appleTokenService.takeTokens).not.toHaveBeenCalled();
			expect(appleTokenService.revokeTokens).not.toHaveBeenCalled();
		});

		it("reports not_found when the account no longer exists", async () => {
			vi.mocked(userRepository.unlinkAppleIdIfOtherMethodExists).mockResolvedValue(false);
			vi.mocked(userRepository.getUserById).mockResolvedValue(null);

			expect(await service.unlinkAppleAccount(7)).toBe("not_found");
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

			expect(await service.tryLinkAppleAccount(7, identity, 3)).toBe("linked");
			expect(userRepository.tryClaimAppleId).toHaveBeenCalledWith(7, "a-1", undefined, 3);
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
			expect(userRepository.tryClaimAppleId).toHaveBeenCalledWith(7, "a-1", "sean@example.com");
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

		it("refuses to merge a verified Apple email into an account whose own address is unverified", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([
				repoUser({ email_verified: false, password: "squatter-knows-this-hash" }),
			]);

			const outcome = await service.findOrCreateAppleUser(identity, undefined, "Europe/London", true);

			expect(outcome).toEqual({ Status: "unverified_account" });
			expect(userRepository.tryClaimAppleId).not.toHaveBeenCalled();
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
				SessionVersion: 0,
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

		it("matches a verified account case-insensitively and refuses to guess on legacy email collisions", async () => {
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([
				repoUser({ id: 7, email: "Sean@Example.com", apple_id: null, email_verified: true }),
			]);
			vi.mocked(userRepository.tryClaimAppleId).mockResolvedValue(true);

			const matched = await service.findOrCreateAppleUser(
				{ ...identity, Email: "  SEAN@EXAMPLE.COM " },
				undefined,
				"Europe/London",
				true,
			);
			expect(matched).toMatchObject({ Status: "ok", UserId: 7 });
			expect(userRepository.getUsersByEmailOrAppleId).toHaveBeenCalledWith("sean@example.com", "a-1");

			vi.mocked(userRepository.tryClaimAppleId).mockClear();
			vi.mocked(userRepository.getUsersByEmailOrAppleId).mockResolvedValue([
				repoUser({ id: 7, email: "Sean@Example.com", apple_id: null, email_verified: true }),
				repoUser({ id: 8, email: "sean@example.com", apple_id: null, email_verified: true }),
			]);

			const ambiguous = await service.findOrCreateAppleUser(identity, undefined, "Europe/London", true);
			expect(ambiguous).toEqual({ Status: "identity_conflict" });
			expect(userRepository.tryClaimAppleId).not.toHaveBeenCalled();
		});
	});

	describe("findOrCreateGoogleUser email normalization", () => {
		const googleIdentity = {
			GoogleUserId: "g-1",
			Username: "Sean",
			Email: "  Sean@Example.COM ",
			EmailVerified: true,
		};

		it("matches a verified account differing only in case and normalizes new signups", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser({ id: 7, email: "sean@example.com", google_id: null, email_verified: true }),
			]);
			vi.mocked(userRepository.tryClaimGoogleId).mockResolvedValue(true);

			const matched = await service.findOrCreateGoogleUser(googleIdentity, "Europe/London", true);
			expect(matched).toMatchObject({ Status: "ok", UserId: 7 });
			expect(userRepository.getUsersByEmailOrGoogleId).toHaveBeenCalledWith("sean@example.com", "g-1");

			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([]);
			vi.mocked(userRepository.createUser).mockResolvedValue(42);
			const created = await service.findOrCreateGoogleUser(googleIdentity, "Europe/London", true);
			expect(created).toMatchObject({ Status: "ok", UserId: 42, Email: "sean@example.com" });
			expect(userRepository.createUser).toHaveBeenCalledWith(expect.objectContaining({ email: "sean@example.com" }));
		});

		it("refuses implicit email merge when legacy rows collide by case, unless one is already linked by google_id", async () => {
			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser({ id: 7, email: "Sean@Example.com", google_id: null, email_verified: true }),
				repoUser({ id: 8, email: "sean@example.com", google_id: null, email_verified: true }),
			]);

			const ambiguous = await service.findOrCreateGoogleUser(googleIdentity, "Europe/London", true);
			expect(ambiguous).toEqual({ Status: "identity_conflict" });
			expect(userRepository.tryClaimGoogleId).not.toHaveBeenCalled();

			vi.mocked(userRepository.getUsersByEmailOrGoogleId).mockResolvedValue([
				repoUser({ id: 7, email: "Sean@Example.com", google_id: null, email_verified: true }),
				repoUser({ id: 8, email: "sean@example.com", google_id: "g-1", email_verified: true }),
			]);
			const linked = await service.findOrCreateGoogleUser(googleIdentity, "Europe/London", true);
			expect(linked).toMatchObject({ Status: "ok", UserId: 8 });
		});
	});
});
