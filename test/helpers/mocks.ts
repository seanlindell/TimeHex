import { TimezoneTimeline } from "~~/app/utils/server/services/timezoneTimeline";
import { vi } from "vitest";
import type { IPaddleApiService } from "~~/app/utils/server/services/interfaces/IPaddleApiService";
import type { IBillingService } from "~~/app/utils/server/services/interfaces/IBillingService";
import type { IApiKeyRepository } from "~~/app/utils/server/repositories/interfaces/IApiKeyRepository";
import type { IBucketRepository } from "~~/app/utils/server/repositories/interfaces/IBucketRepository";
import type { IDayRecordRepository } from "~~/app/utils/server/repositories/interfaces/IDayRecordRepository";
import type { IEmailVerificationTokenRepository } from "~~/app/utils/server/repositories/interfaces/IEmailVerificationTokenRepository";
import type { IPasswordResetTokenRepository } from "~~/app/utils/server/repositories/interfaces/IPasswordResetTokenRepository";
import type { IAccountDeletionTokenRepository } from "~~/app/utils/server/repositories/interfaces/IAccountDeletionTokenRepository";
import type { IEmailChangeRequestRepository } from "~~/app/utils/server/repositories/interfaces/IEmailChangeRequestRepository";
import type { IEntryRepository } from "~~/app/utils/server/repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "~~/app/utils/server/repositories/interfaces/IFlowRepository";
import type { IGoalRepository } from "~~/app/utils/server/repositories/interfaces/IGoalRepository";
import type { IGoalOverrideRepository } from "~~/app/utils/server/repositories/interfaces/IGoalOverrideRepository";
import type { ISettingsRepository } from "~~/app/utils/server/repositories/interfaces/ISettingsRepository";
import type { ITagRepository } from "~~/app/utils/server/repositories/interfaces/ITagRepository";
import type { IHealthRepository } from "~~/app/utils/server/repositories/interfaces/IHealthRepository";
import type { ITimezoneRepository } from "~~/app/utils/server/repositories/interfaces/ITimezoneRepository";
import type { IUserRepository } from "~~/app/utils/server/repositories/interfaces/IUserRepository";
import type { IDashboardWidgetRepository } from "~~/app/utils/server/repositories/interfaces/IDashboardWidgetRepository";
import type { IRateLimitViolationRepository } from "~~/app/utils/server/repositories/interfaces/IRateLimitViolationRepository";
import type { IGoalService } from "~~/app/utils/server/services/interfaces/IGoalService";
import type { IPercentageService } from "~~/app/utils/server/services/interfaces/IPercentageService";
import type { ITimezoneService } from "~~/app/utils/server/services/interfaces/ITimezoneService";
import type { IDayRecordService } from "~~/app/utils/server/services/interfaces/IDayRecordService";
import type { ITransactionManager } from "~~/app/utils/server/interfaces/ITransactionManager";
import type { IRateLimitService } from "~~/app/utils/server/services/interfaces/IRateLimitService";
import type { IExportRepository } from "~~/app/utils/server/repositories/interfaces/IExportRepository";
import type { IBrowserTriggerRepository } from "~~/app/utils/server/repositories/interfaces/IBrowserTriggerRepository";
import type { IAppleRefreshTokenRepository } from "~~/app/utils/server/repositories/interfaces/IAppleRefreshTokenRepository";
import type { IAppleTokenService } from "~~/app/utils/server/services/interfaces/IAppleTokenService";
import type { IClientAuthorizationCodeRepository } from "~~/app/utils/server/repositories/interfaces/IClientAuthorizationCodeRepository";
import type { IOAuthRepository } from "~~/app/utils/server/repositories/interfaces/IOAuthRepository";

/**
 * Each factory returns a fully-mocked implementation of the corresponding
 * interface: every method is an independent `vi.fn()`. Tests stub return
 * values with `vi.mocked(repo.method).mockResolvedValue(...)` and assert call
 * counts with `expect(repo.method).toHaveBeenCalledTimes(n)`.
 */

export function mockApiKeyRepository(): IApiKeyRepository {
	return {
		getApiKeysByUserId: vi.fn(),
		getApiKeyAuthByKeyHash: vi.fn(),
		createApiKey: vi.fn(),
		deleteApiKey: vi.fn(),
		deleteApiKeysByUserId: vi.fn(),
	};
}

export function mockRateLimitViolationRepository(): IRateLimitViolationRepository {
	return {
		recordViolation: vi.fn(),
		deleteViolationsByKeys: vi.fn(),
	};
}

export function mockBucketRepository(): IBucketRepository {
	return {
		createBucket: vi.fn(),
		getActiveBuckets: vi.fn(),
		getDeletedBuckets: vi.fn(),
		getBucketById: vi.fn(),
		getBucketsByIds: vi.fn(),
		getActiveBucketById: vi.fn(),
		getActiveBucketByCode: vi.fn(),
		getBucketByIdUnscoped: vi.fn(),
		getBucketByCode: vi.fn(),
		updateBucket: vi.fn(),
		softDeleteBucket: vi.fn(),
		restoreBucket: vi.fn(),
		deleteBucketById: vi.fn(),
		deleteBucketsByUserId: vi.fn(),
	};
}

export function mockDayRecordRepository(): IDayRecordRepository {
	return {
		lockUserCache: vi.fn(),
        invalidateCache: vi.fn(),
        getDayRecordsByDates: vi.fn().mockResolvedValue([]),
        getGoalInstancesForRecords: vi.fn().mockResolvedValue([]),
        getDayRecordByDate: vi.fn(),
		createDayRecord: vi.fn(),
		createDayRecords: vi.fn().mockResolvedValue([]),
		deleteDayRecord: vi.fn(),
		getDayRecordGoalInstancesWithGoal: vi.fn(),
		createDayRecordGoalInstances: vi.fn(),
		deleteDayRecordGoalInstances: vi.fn(),
		deleteDayRecordGoalInstancesByUserId: vi.fn(),
		deleteDayRecordsByUserId: vi.fn(),
		deleteDayRecordsBetween: vi.fn(),
	};
}

export function mockEmailVerificationTokenRepository(): IEmailVerificationTokenRepository {
	return {
		getTokenByToken: vi.fn(),
		createToken: vi.fn(),
		deleteExpired: vi.fn(),
		deleteTokensByUserId: vi.fn(),
		consumeToken: vi.fn(),
		activateByToken: vi.fn().mockResolvedValue(true),
		deleteByToken: vi.fn(),
	};
}

export function mockPasswordResetTokenRepository(): IPasswordResetTokenRepository {
	return {
		getTokenByToken: vi.fn(),
		createToken: vi.fn(),
		deleteExpiredOrById: vi.fn(),
		deleteTokensByUserId: vi.fn(),
		consumeTokenForUser: vi.fn(),
		activateByToken: vi.fn().mockResolvedValue(true),
		deleteByToken: vi.fn(),
	};
}

export function mockAccountDeletionTokenRepository(): IAccountDeletionTokenRepository {
	return {
		getTokenByToken: vi.fn(),
		createToken: vi.fn(),
		deleteTokensByUserId: vi.fn(),
		activateByToken: vi.fn().mockResolvedValue(true),
		deleteByToken: vi.fn(),
	};
}

export function mockEmailChangeRequestRepository(): IEmailChangeRequestRepository {
	return {
		getActiveRequestByUserId: vi.fn().mockResolvedValue(null),
		getRequestByToken: vi.fn().mockResolvedValue(null),
		getRequestByCancelToken: vi.fn().mockResolvedValue(null),
		createRequest: vi.fn().mockResolvedValue(true),
		deleteRequestsByUserId: vi.fn().mockResolvedValue(false),
		consumeRequest: vi.fn().mockResolvedValue(true),
		deleteByCancelToken: vi.fn().mockResolvedValue(null),
		activateByToken: vi.fn().mockResolvedValue(true),
		deleteByToken: vi.fn().mockResolvedValue(true),
		deleteExpired: vi.fn().mockResolvedValue(true),
	};
}

export function mockEntryRepository(): IEntryRepository {
	return {
		getEntryById: vi.fn(),
		getEntryByIdUnscoped: vi.fn(),
		getEntriesWithSameTimes: vi.fn(),
		getEntriesWithBucketOverlappingRange: vi.fn(),
		searchEntriesWithBucket: vi.fn(),
		getBucketTotalsWithinRange: vi.fn(),
		getEntriesWithBucketCrossingRange: vi.fn(),
		createEntry: vi.fn(),
		updateEntry: vi.fn(),
		deleteEntryById: vi.fn(),
		deleteEntryByIdUnscoped: vi.fn(),
		deleteEntriesByUserId: vi.fn(),
		getFirstEntryTimes: vi.fn(),
		countEntriesByBucketId: vi.fn(),
		deleteEntriesByBucketId: vi.fn(),
	};
}

export function mockFlowRepository(): IFlowRepository {
	return {
		getCurrentFlow: vi.fn(),
		getCurrentFlowForUpdate: vi.fn(),
		getCurrentFlowWithBucket: vi.fn(),
		createFlow: vi.fn(),
		restartFlow: vi.fn().mockResolvedValue(2),
		updateCurrentFlow: vi.fn(),
		deleteCurrentFlow: vi.fn(),
	};
}

export function mockGoalRepository(): IGoalRepository {
	return {
		createGoal: vi.fn(),
		getGoalByIdUnscoped: vi.fn(),
		getGoalsWithActivePeriod: vi.fn(),
		getGoalWithBucketsById: vi.fn(),
		createGoalBuckets: vi.fn(),
		createGoalRanges: vi.fn(),
		createGoalPeriod: vi.fn(),
		endGoalPeriods: vi.fn(),
		getGoalRangesByGoalId: vi.fn(),
		getActiveGoalIds: vi.fn(),
		getActiveGoalIdsAt: vi.fn(),
		getGoalIdsActiveBetween: vi.fn(),
		getGoalsWithRelationsByIds: vi.fn(),
		deleteGoalRangesByUserId: vi.fn(),
		deleteGoalBucketsByBucketId: vi.fn(),
		deleteGoalBucketsByUserId: vi.fn(),
		deleteGoalPeriodsByUserId: vi.fn(),
		deleteGoalsByUserId: vi.fn(),
	};
}

export function mockGoalOverrideRepository(): IGoalOverrideRepository {
	return {
		createOverride: vi.fn(),
		getOverrideById: vi.fn(),
		getOverridesByGoalIdsAndDate: vi.fn().mockResolvedValue([]),
		getOverridesByGoalIdsAndDates: vi.fn().mockResolvedValue([]),
		updateOverride: vi.fn(),
		moveOverridesFromDate: vi.fn().mockResolvedValue(0),
		deleteOverride: vi.fn(),
		deleteOverridesByUserId: vi.fn(),
	};
}

export function mockSettingsRepository(): ISettingsRepository {
	return {
		getSettingsByUserId: vi.fn(),
		getSettingsByUserIdForUpdate: vi.fn(),
		getUserTimezone: vi.fn(),
		getUserSettingsView: vi.fn(),
		createSettings: vi.fn(),
		updateSettings: vi.fn(),
		deleteSettingsByUserId: vi.fn(),
	};
}

export function mockTagRepository(): ITagRepository {
	return {
		getAllTags: vi.fn(),
		getTagById: vi.fn(),
		getTagByIdUnscoped: vi.fn(),
		getTagByCode: vi.fn(),
		getTagsByIds: vi.fn().mockResolvedValue([]),
		createTag: vi.fn(),
		updateTag: vi.fn(),
		deleteTagById: vi.fn(),
		getEntryTagsByEntryId: vi.fn(),
		getTagDetailsForEntryIds: vi.fn().mockResolvedValue([]),
		createEntryTags: vi.fn(),
		deleteEntryTagsByEntryId: vi.fn(),
		deleteEntryTagsByTagId: vi.fn(),
		getFlowTagsByFlowId: vi.fn().mockResolvedValue([]),
		createFlowTags: vi.fn(),
		deleteFlowTagsByFlowId: vi.fn(),
		deleteFlowTagsByTagId: vi.fn(),
		deleteEntryTagsByBucketId: vi.fn(),
		deleteEntryTagsByUserId: vi.fn(),
		deleteFlowTagsByUserId: vi.fn(),
		deleteTagsByUserId: vi.fn(),
	};
}

export function mockHealthRepository(): IHealthRepository {
	return {
		ping: vi.fn(),
	};
}

export function mockTimezoneRepository(): ITimezoneRepository {
	return {
		getAllTimezones: vi.fn(),
		getTimezoneByName: vi.fn(),
		getTimezoneById: vi.fn(),
		getTimezoneHistory: vi.fn().mockResolvedValue([]),
		createTimezoneHistory: vi.fn(),
		deleteTimezoneHistoryByUserId: vi.fn(),
	};
}

export function mockUserRepository(): IUserRepository {
	return {
		createUser: vi.fn(),
		hasAnyUser: vi.fn(),
		lockFirstAccountGate: vi.fn(),
		lockUserAuthTokens: vi.fn(),
		getUserById: vi.fn(),
		getUserByIdForUpdate: vi.fn(),
		getUserByEmail: vi.fn(),
		getUsersByEmail: vi.fn(),
		getUsersByEmailOrGoogleId: vi.fn(),
		getUserByGoogleId: vi.fn(),
		getUsersByEmailOrAppleId: vi.fn(),
		getUserByAppleId: vi.fn(),
		getAccountStateByUserId: vi.fn(),
		getOtherUserByEmail: vi.fn(),
		updateUserProfile: vi.fn(),
		unlinkGoogleIdIfOtherMethodExists: vi.fn(),
		tryClaimGoogleId: vi.fn(),
		unlinkAppleIdIfOtherMethodExists: vi.fn(),
		tryClaimAppleId: vi.fn(),
		verifyEmailIfCurrent: vi.fn(),
		resetPassword: vi.fn(),
		changePassword: vi.fn(),
		endSessions: vi.fn(),
		deleteUserById: vi.fn(),
		getUserByBillingSubscriptionId: vi.fn(),
		applySubscriptionEvent: vi.fn(),
		claimCheckoutCustomer: vi.fn().mockResolvedValue(true),
		replaceCheckoutTransaction: vi.fn().mockResolvedValue(true),
		setComplimentary: vi.fn(),
		clearComplimentary: vi.fn(),
		grantOpenEndedComplimentaryToAll: vi.fn(),
	};
}

export function mockRateLimitService(): IRateLimitService {
	return {
		consume: vi.fn().mockResolvedValue({ Allowed: true, RetryAfterSeconds: 0 }),
		deleteAccountViolations: vi.fn().mockResolvedValue(undefined),
		clearAccountLimits: vi.fn().mockResolvedValue(undefined),
	};
}

export function mockPaddleApiService(): IPaddleApiService {
	return {
		listOpenSubscriptions: vi.fn().mockResolvedValue([]),
		getSubscription: vi.fn().mockResolvedValue(null),
		getTransaction: vi.fn().mockResolvedValue(null),
		createTransaction: vi.fn(),
		cancelTransaction: vi.fn().mockResolvedValue(undefined),
		findOrCreateCustomer: vi.fn(),
		createPortalSession: vi.fn(),
	};
}

export function mockBillingService(): IBillingService {
	return {
		isConfigured: vi.fn().mockReturnValue(false),
		getSubscription: vi.fn().mockResolvedValue({
			Status: null,
			PaidThrough: null,
			CancelsAt: null,
			ResumesAt: null,
			Complimentary: false,
			ComplimentaryUntil: null,
			Entitled: true,
		}),
		getConfig: vi.fn(),
		openCheckout: vi.fn(),
		openPortal: vi.fn(),
		clearForDeletion: vi.fn().mockResolvedValue({ Status: "clear", Snapshot: null }),
		isClearanceCurrent: vi.fn().mockResolvedValue(true),
		isStillBilling: vi.fn().mockResolvedValue(false),
		isEntitled: vi.fn().mockResolvedValue(true),
		grantComplimentary: vi.fn(),
		revokeComplimentary: vi.fn(),
		grandfatherAllAccounts: vi.fn(),
		handleWebhook: vi.fn(),
	};
}

export function mockDashboardWidgetRepository(): IDashboardWidgetRepository {
	return {
		lockUserDashboard: vi.fn(),
		getWidgetsByUserId: vi.fn(),
		deleteWidgetsByUserId: vi.fn(),
		insertWidgets: vi.fn(),
	};
}

export function mockBrowserTriggerRepository(): IBrowserTriggerRepository {
	return {
		lockUserTriggers: vi.fn(),
		getTriggersByUserId: vi.fn(),
		getTrigger: vi.fn(),
		countTriggersByUserId: vi.fn(),
		getMaxPosition: vi.fn(),
		insertTrigger: vi.fn(),
		updateTrigger: vi.fn(),
		deleteTrigger: vi.fn(),
		setPosition: vi.fn(),
		deleteTriggersByUserId: vi.fn(),
	};
}

export function mockClientAuthorizationCodeRepository(): IClientAuthorizationCodeRepository {
	return {
		insertCode: vi.fn(),
		consumeCode: vi.fn(),
		deleteExpiredCodes: vi.fn(),
		deleteCodesByUserId: vi.fn(),
	};
}

export function mockOAuthRepository(): IOAuthRepository {
	return {
		insertClient: vi.fn(),
		getClientByClientId: vi.fn(),
		touchClient: vi.fn(),
		deleteUnusedClients: vi.fn(),
		insertCode: vi.fn(),
		consumeCode: vi.fn(),
		deleteExpiredCodes: vi.fn(),
		upsertGrant: vi.fn(),
		touchGrant: vi.fn(),
		getGrantsByUserId: vi.fn(),
		deleteGrant: vi.fn(),
		deleteGrantById: vi.fn(),
		deleteAllByUserId: vi.fn(),
		insertTokens: vi.fn(),
		deleteTokensByGrantId: vi.fn(),
		deleteExpiredTokens: vi.fn(),
		getRefreshTokenForUpdate: vi.fn(),
		markTokenUsed: vi.fn(),
		getAuthByAccessToken: vi.fn(),
	};
}

export function mockAppleRefreshTokenRepository(): IAppleRefreshTokenRepository {
	return {
		upsertToken: vi.fn(),
		takeTokensByUserId: vi.fn().mockResolvedValue([]),
		deleteTokensIfAppleUnlinked: vi.fn(),
	};
}

export function mockAppleTokenService(): IAppleTokenService {
	return {
		sealToken: vi.fn().mockReturnValue(null),
		saveToken: vi.fn(),
		takeTokens: vi.fn().mockResolvedValue([]),
		revokeTokens: vi.fn().mockResolvedValue(false),
	};
}

export function mockGoalService(): IGoalService {
	return {
		getActiveGoals: vi.fn(),
		getGoalById: vi.fn(),
		getGoalRanges: vi.fn(),
		createGoal: vi.fn(),
		updateGoal: vi.fn(),
		deleteGoal: vi.fn(),
		getActiveGoalsWithRelations: vi.fn(),
		getGoalsWithRelationsActiveBetween: vi.fn().mockResolvedValue([]),
		getProgress: vi.fn(),
	};
}

export function mockPercentageService(): IPercentageService {
	return {
		calculateDayPercentage: vi.fn(),
		calculateDayPercentageFromRange: vi.fn(),
		calculateDayPercentages: vi.fn().mockResolvedValue([]),
		getTodayPercentage: vi.fn(),
		getTodayGoalStatuses: vi.fn(),
		getTodayGoalCompletionSeries: vi.fn(),
	};
}

export function mockTimezoneService(): ITimezoneService {
	return {
		getAllTimezones: vi.fn(),
		getTimeline: vi.fn().mockResolvedValue(new TimezoneTimeline([], "America/New_York")),
		getDayBounds: vi.fn(),
	};
}

export function mockDayRecordService(): IDayRecordService {
	return {
		getDayRecord: vi.fn(),
		getDayRecordsForRange: vi.fn(),
		getRecentDayPercentages: vi.fn(),
	};
}

/**
 * A transaction manager that simply runs the callback inline — no real database
 * transaction is opened. This lets the wrapped repository writes execute (and be
 * asserted on) exactly as they would outside a transaction.
 */
export function mockTransactionManager(): ITransactionManager {
	return {
		run: vi.fn((work: () => Promise<unknown>) => work()) as ITransactionManager["run"],
		runReadOnlySnapshot: vi.fn((work: () => Promise<unknown>) => work()) as ITransactionManager["runReadOnlySnapshot"],
	};
}

export function mockExportRepository(): IExportRepository {
	return {
		getBuckets: vi.fn(),
		getTags: vi.fn(),
		getEntries: vi.fn(),
		getEntryTags: vi.fn(),
		getGoals: vi.fn(),
		getGoalBuckets: vi.fn(),
		getGoalRanges: vi.fn(),
		getGoalPeriods: vi.fn(),
		getGoalOverrides: vi.fn(),
		getSettings: vi.fn(),
		getTimezoneHistory: vi.fn(),
		getDashboardWidgets: vi.fn(),
		getBrowserTriggers: vi.fn(),
	};
}
