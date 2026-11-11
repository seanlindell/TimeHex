import { createContainer, asClass, InjectionMode, type AwilixContainer } from "awilix";
import type { IApiKeyRepository } from "../../app/utils/server/repositories/interfaces/IApiKeyRepository";
import type { IBucketRepository } from "../../app/utils/server/repositories/interfaces/IBucketRepository";
import type { IDayRecordRepository } from "../../app/utils/server/repositories/interfaces/IDayRecordRepository";
import type { IEmailVerificationTokenRepository } from "../../app/utils/server/repositories/interfaces/IEmailVerificationTokenRepository";
import type { IEntryRepository } from "../../app/utils/server/repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "../../app/utils/server/repositories/interfaces/IFlowRepository";
import type { IGoalRepository } from "../../app/utils/server/repositories/interfaces/IGoalRepository";
import type { IGoalOverrideRepository } from "../../app/utils/server/repositories/interfaces/IGoalOverrideRepository";
import type { IPasswordResetTokenRepository } from "../../app/utils/server/repositories/interfaces/IPasswordResetTokenRepository";
import type { IAccountDeletionTokenRepository } from "../../app/utils/server/repositories/interfaces/IAccountDeletionTokenRepository";
import type { ISettingsRepository } from "../../app/utils/server/repositories/interfaces/ISettingsRepository";
import type { ITagRepository } from "../../app/utils/server/repositories/interfaces/ITagRepository";
import type { ITimezoneRepository } from "../../app/utils/server/repositories/interfaces/ITimezoneRepository";
import type { IUserRepository } from "../../app/utils/server/repositories/interfaces/IUserRepository";
import type { IDashboardWidgetRepository } from "../../app/utils/server/repositories/interfaces/IDashboardWidgetRepository";
import type { IHealthRepository } from "../../app/utils/server/repositories/interfaces/IHealthRepository";
import type { IRateLimitViolationRepository } from "../../app/utils/server/repositories/interfaces/IRateLimitViolationRepository";
import type { IApiKeyService } from "../../app/utils/server/services/interfaces/IApiKeyService";
import type { IBucketService } from "../../app/utils/server/services/interfaces/IBucketService";
import type { IFlowService } from "../../app/utils/server/services/interfaces/IFlowService";
import type { IGoalService } from "../../app/utils/server/services/interfaces/IGoalService";
import type { IGoalOverrideService } from "../../app/utils/server/services/interfaces/IGoalOverrideService";
import type { ISettingsService } from "../../app/utils/server/services/interfaces/ISettingsService";
import type { IUserService } from "../../app/utils/server/services/interfaces/IUserService";
import type { IAppleAuthService } from "../../app/utils/server/services/interfaces/IAppleAuthService";
import type { IEmailService } from "../../app/utils/server/services/interfaces/IEmailService";
import type { IPasswordResetService } from "../../app/utils/server/services/interfaces/IPasswordResetService";
import type { ITimezoneService } from "../../app/utils/server/services/interfaces/ITimezoneService";
import type { IPercentageService } from "../../app/utils/server/services/interfaces/IPercentageService";
import type { IDayRecordService } from "../../app/utils/server/services/interfaces/IDayRecordService";
import type { ICompositeService } from "../../app/utils/server/services/interfaces/ICompositeService";
import type { IEntryService } from "../../app/utils/server/services/interfaces/IEntryService";
import type { ITagService } from "../../app/utils/server/services/interfaces/ITagService";
import type { IRateLimitService } from "../../app/utils/server/services/interfaces/IRateLimitService";
import type { IDashboardWidgetService } from "../../app/utils/server/services/interfaces/IDashboardWidgetService";
import type { IHealthService } from "../../app/utils/server/services/interfaces/IHealthService";
import type { IBillingService } from "../../app/utils/server/services/interfaces/IBillingService";
import type { ITransactionManager } from "../../app/utils/server/interfaces/ITransactionManager";
import { ApiKeyRepository } from "../../app/utils/server/repositories/ApiKeyRepository";
import { BucketRepository } from "../../app/utils/server/repositories/BucketRepository";
import { DayRecordRepository } from "../../app/utils/server/repositories/DayRecordRepository";
import { EmailVerificationTokenRepository } from "../../app/utils/server/repositories/EmailVerificationTokenRepository";
import { PasswordResetTokenRepository } from "../../app/utils/server/repositories/PasswordResetTokenRepository";
import { AccountDeletionTokenRepository } from "../../app/utils/server/repositories/AccountDeletionTokenRepository";
import { EntryRepository } from "../../app/utils/server/repositories/EntryRepository";
import { FlowRepository } from "../../app/utils/server/repositories/FlowRepository";
import { GoalRepository } from "../../app/utils/server/repositories/GoalRepository";
import { GoalOverrideRepository } from "../../app/utils/server/repositories/GoalOverrideRepository";
import { SettingsRepository } from "../../app/utils/server/repositories/SettingsRepository";
import { TagRepository } from "../../app/utils/server/repositories/TagRepository";
import { TimezoneRepository } from "../../app/utils/server/repositories/TimezoneRepository";
import { UserRepository } from "../../app/utils/server/repositories/UserRepository";
import { DashboardWidgetRepository } from "../../app/utils/server/repositories/DashboardWidgetRepository";
import { HealthRepository } from "../../app/utils/server/repositories/HealthRepository";
import { RateLimitViolationRepository } from "../../app/utils/server/repositories/RateLimitViolationRepository";
import { ApiKeyService } from "../../app/utils/server/services/ApiKeyService";
import { BucketService } from "../../app/utils/server/services/BucketService";
import { FlowService } from "../../app/utils/server/services/FlowService";
import { GoalService } from "../../app/utils/server/services/GoalService";
import { GoalOverrideService } from "../../app/utils/server/services/GoalOverrideService";
import { SettingsService } from "../../app/utils/server/services/SettingsService";
import { UserService } from "../../app/utils/server/services/UserService";
import { AppleAuthService } from "../../app/utils/server/services/AppleAuthService";
import { EmailService } from "../../app/utils/server/services/EmailService";
import { PasswordResetService } from "../../app/utils/server/services/PasswordResetService";
import { TimezoneService } from "../../app/utils/server/services/TimezoneService";
import { PercentageService } from "../../app/utils/server/services/PercentageService";
import { DayRecordService } from "../../app/utils/server/services/DayRecordService";
import { CompositeService } from "../../app/utils/server/services/CompositeService";
import { EntryService } from "../../app/utils/server/services/EntryService";
import { TagService } from "../../app/utils/server/services/TagService";
import { RateLimitService } from "../../app/utils/server/services/RateLimitService";
import { DashboardWidgetService } from "../../app/utils/server/services/DashboardWidgetService";
import { HealthService } from "../../app/utils/server/services/HealthService";
import { PaddleBillingService } from "../../app/utils/server/services/PaddleBillingService";
import { TransactionManager } from "../../app/utils/server/TransactionManager";

// Type map so container.resolve() is fully typed
export interface AppContainer {
  apiKeyRepository: IApiKeyRepository;
  bucketRepository: IBucketRepository;
  dayRecordRepository: IDayRecordRepository;
  emailVerificationTokenRepository: IEmailVerificationTokenRepository;
  passwordResetTokenRepository: IPasswordResetTokenRepository;
  accountDeletionTokenRepository: IAccountDeletionTokenRepository;
  entryRepository: IEntryRepository;
  flowRepository: IFlowRepository;
  goalRepository: IGoalRepository;
  goalOverrideRepository: IGoalOverrideRepository;
  settingsRepository: ISettingsRepository;
  tagRepository: ITagRepository;
  timezoneRepository: ITimezoneRepository;
  userRepository: IUserRepository;
  dashboardWidgetRepository: IDashboardWidgetRepository;
  rateLimitViolationRepository: IRateLimitViolationRepository;
  healthRepository: IHealthRepository;
  apiKeyService: IApiKeyService;
  bucketService: IBucketService;
  flowService: IFlowService;
  goalService: IGoalService;
  goalOverrideService: IGoalOverrideService;
  settingsService: ISettingsService;
  userService: IUserService;
  appleAuthService: IAppleAuthService;
  emailService: IEmailService;
  passwordResetService: IPasswordResetService;
  timezoneService: ITimezoneService;
  percentageService: IPercentageService;
  dayRecordService: IDayRecordService;
  compositeService: ICompositeService;
  entryService: IEntryService;
  tagService: ITagService;
  rateLimitService: IRateLimitService;
  dashboardWidgetService: IDashboardWidgetService;
  healthService: IHealthService;
  // Bound to one provider here; the rest of the app only sees IBillingService.
  billingService: IBillingService;
  transactionManager: ITransactionManager;
}

let container: AwilixContainer<AppContainer> | null = null;

export function getContainer(): AwilixContainer<AppContainer> {
  if (container) return container;

  container = createContainer<AppContainer>({
    injectionMode: InjectionMode.PROXY, // default — names match
    strict: true, // throw on unresolved deps instead of returning undefined
  });

  container.register({
    apiKeyRepository: asClass(ApiKeyRepository).singleton(),
    bucketRepository: asClass(BucketRepository).singleton(),
    dayRecordRepository: asClass(DayRecordRepository).singleton(),
    emailVerificationTokenRepository: asClass(EmailVerificationTokenRepository).singleton(),
    passwordResetTokenRepository: asClass(PasswordResetTokenRepository).singleton(),
    accountDeletionTokenRepository: asClass(AccountDeletionTokenRepository).singleton(),
    entryRepository: asClass(EntryRepository).singleton(),
    flowRepository: asClass(FlowRepository).singleton(),
    goalRepository: asClass(GoalRepository).singleton(),
    goalOverrideRepository: asClass(GoalOverrideRepository).singleton(),
    settingsRepository: asClass(SettingsRepository).singleton(),
    tagRepository: asClass(TagRepository).singleton(),
    timezoneRepository: asClass(TimezoneRepository).singleton(),
    userRepository: asClass(UserRepository).singleton(),
    dashboardWidgetRepository: asClass(DashboardWidgetRepository).singleton(),
    rateLimitViolationRepository: asClass(RateLimitViolationRepository).singleton(),
    healthRepository: asClass(HealthRepository).singleton(),
    apiKeyService: asClass(ApiKeyService).singleton(),
    bucketService: asClass(BucketService).singleton(),
    flowService: asClass(FlowService).singleton(),
    goalService: asClass(GoalService).singleton(),
    goalOverrideService: asClass(GoalOverrideService).singleton(),
    settingsService: asClass(SettingsService).singleton(),
    userService: asClass(UserService).singleton(),
    appleAuthService: asClass(AppleAuthService).singleton(),
    emailService: asClass(EmailService).singleton(),
    passwordResetService: asClass(PasswordResetService).singleton(),
    timezoneService: asClass(TimezoneService).singleton(),
    percentageService: asClass(PercentageService).singleton(),
    dayRecordService: asClass(DayRecordService).singleton(),
    compositeService: asClass(CompositeService).singleton(),
    entryService: asClass(EntryService).singleton(),
    tagService: asClass(TagService).singleton(),
    rateLimitService: asClass(RateLimitService).singleton(),
    dashboardWidgetService: asClass(DashboardWidgetService).singleton(),
    healthService: asClass(HealthService).singleton(),
    billingService: asClass(PaddleBillingService).singleton(),
    transactionManager: asClass(TransactionManager).singleton(),
  });

  return container;
}
