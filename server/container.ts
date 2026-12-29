import { DayCacheService } from "../app/utils/server/services/DayCacheService";
import { ImportRepository } from "../app/utils/server/repositories/ImportRepository";
import type { IImportRepository } from "../app/utils/server/repositories/interfaces/IImportRepository";
import { ImportService } from "../app/utils/server/services/ImportService";
import type { IImportService } from "../app/utils/server/services/interfaces/IImportService";
// Imported by path, not auto-imported: the integration suite loads this file outside Nitro.
import { ReportService } from "../app/utils/server/services/ReportService";
import type { IReportService } from "../app/utils/server/services/interfaces/IReportService";
import type { ContainerSetup } from "ls-layerbase/server/utils/container";
import type { IApiKeyRepository } from "../app/utils/server/repositories/interfaces/IApiKeyRepository";
import type { IBucketRepository } from "../app/utils/server/repositories/interfaces/IBucketRepository";
import type { IDayRecordRepository } from "../app/utils/server/repositories/interfaces/IDayRecordRepository";
import type { IEmailVerificationTokenRepository } from "../app/utils/server/repositories/interfaces/IEmailVerificationTokenRepository";
import type { IEntryRepository } from "../app/utils/server/repositories/interfaces/IEntryRepository";
import type { IFlowRepository } from "../app/utils/server/repositories/interfaces/IFlowRepository";
import type { IGoalRepository } from "../app/utils/server/repositories/interfaces/IGoalRepository";
import type { IGoalOverrideRepository } from "../app/utils/server/repositories/interfaces/IGoalOverrideRepository";
import type { IPasswordResetTokenRepository } from "../app/utils/server/repositories/interfaces/IPasswordResetTokenRepository";
import type { IAccountDeletionTokenRepository } from "../app/utils/server/repositories/interfaces/IAccountDeletionTokenRepository";
import type { IEmailChangeRequestRepository } from "../app/utils/server/repositories/interfaces/IEmailChangeRequestRepository";
import type { ISettingsRepository } from "../app/utils/server/repositories/interfaces/ISettingsRepository";
import type { ITagRepository } from "../app/utils/server/repositories/interfaces/ITagRepository";
import type { ITimezoneRepository } from "../app/utils/server/repositories/interfaces/ITimezoneRepository";
import type { IUserRepository } from "../app/utils/server/repositories/interfaces/IUserRepository";
import type { IDashboardWidgetRepository } from "../app/utils/server/repositories/interfaces/IDashboardWidgetRepository";
import type { IHealthRepository } from "../app/utils/server/repositories/interfaces/IHealthRepository";
import type { IRateLimitViolationRepository } from "../app/utils/server/repositories/interfaces/IRateLimitViolationRepository";
import type { IExportRepository } from "../app/utils/server/repositories/interfaces/IExportRepository";
import type { IApiKeyService } from "../app/utils/server/services/interfaces/IApiKeyService";
import type { IBucketService } from "../app/utils/server/services/interfaces/IBucketService";
import type { IFlowService } from "../app/utils/server/services/interfaces/IFlowService";
import type { IGoalService } from "../app/utils/server/services/interfaces/IGoalService";
import type { IGoalOverrideService } from "../app/utils/server/services/interfaces/IGoalOverrideService";
import type { ISettingsService } from "../app/utils/server/services/interfaces/ISettingsService";
import type { IUserService } from "../app/utils/server/services/interfaces/IUserService";
import type { IAppleAuthService } from "../app/utils/server/services/interfaces/IAppleAuthService";
import type { IEmailService } from "../app/utils/server/services/interfaces/IEmailService";
import type { IPasswordResetService } from "../app/utils/server/services/interfaces/IPasswordResetService";
import type { ITimezoneService } from "../app/utils/server/services/interfaces/ITimezoneService";
import type { IPercentageService } from "../app/utils/server/services/interfaces/IPercentageService";
import type { IDayRecordService } from "../app/utils/server/services/interfaces/IDayRecordService";
import type { ICompositeService } from "../app/utils/server/services/interfaces/ICompositeService";
import type { IEntryService } from "../app/utils/server/services/interfaces/IEntryService";
import type { ITagService } from "../app/utils/server/services/interfaces/ITagService";
import type { IRateLimitService } from "../app/utils/server/services/interfaces/IRateLimitService";
import type { IDashboardWidgetService } from "../app/utils/server/services/interfaces/IDashboardWidgetService";
import type { IBillingService } from "../app/utils/server/services/interfaces/IBillingService";
import type { IDataExportService } from "../app/utils/server/services/interfaces/IDataExportService";
import type { ITransactionManager } from "../app/utils/server/interfaces/ITransactionManager";
import { ApiKeyRepository } from "../app/utils/server/repositories/ApiKeyRepository";
import { BucketRepository } from "../app/utils/server/repositories/BucketRepository";
import { DayRecordRepository } from "../app/utils/server/repositories/DayRecordRepository";
import { EmailVerificationTokenRepository } from "../app/utils/server/repositories/EmailVerificationTokenRepository";
import { PasswordResetTokenRepository } from "../app/utils/server/repositories/PasswordResetTokenRepository";
import { AccountDeletionTokenRepository } from "../app/utils/server/repositories/AccountDeletionTokenRepository";
import { EmailChangeRequestRepository } from "../app/utils/server/repositories/EmailChangeRequestRepository";
import { EntryRepository } from "../app/utils/server/repositories/EntryRepository";
import { FlowRepository } from "../app/utils/server/repositories/FlowRepository";
import { GoalRepository } from "../app/utils/server/repositories/GoalRepository";
import { GoalOverrideRepository } from "../app/utils/server/repositories/GoalOverrideRepository";
import { SettingsRepository } from "../app/utils/server/repositories/SettingsRepository";
import { TagRepository } from "../app/utils/server/repositories/TagRepository";
import { TimezoneRepository } from "../app/utils/server/repositories/TimezoneRepository";
import { UserRepository } from "../app/utils/server/repositories/UserRepository";
import { DashboardWidgetRepository } from "../app/utils/server/repositories/DashboardWidgetRepository";
import { HealthRepository } from "../app/utils/server/repositories/HealthRepository";
import { RateLimitViolationRepository } from "../app/utils/server/repositories/RateLimitViolationRepository";
import { ExportRepository } from "../app/utils/server/repositories/ExportRepository";
import { ApiKeyService } from "../app/utils/server/services/ApiKeyService";
import { BucketService } from "../app/utils/server/services/BucketService";
import { FlowService } from "../app/utils/server/services/FlowService";
import { GoalService } from "../app/utils/server/services/GoalService";
import { GoalOverrideService } from "../app/utils/server/services/GoalOverrideService";
import { SettingsService } from "../app/utils/server/services/SettingsService";
import { UserService } from "../app/utils/server/services/UserService";
import { AppleAuthService } from "../app/utils/server/services/AppleAuthService";
import { EmailService } from "../app/utils/server/services/EmailService";
import { PasswordResetService } from "../app/utils/server/services/PasswordResetService";
import { TimezoneService } from "../app/utils/server/services/TimezoneService";
import { PercentageService } from "../app/utils/server/services/PercentageService";
import { DayRecordService } from "../app/utils/server/services/DayRecordService";
import { CompositeService } from "../app/utils/server/services/CompositeService";
import { EntryService } from "../app/utils/server/services/EntryService";
import { TagService } from "../app/utils/server/services/TagService";
import { RateLimitService } from "../app/utils/server/services/RateLimitService";
import { DashboardWidgetService } from "../app/utils/server/services/DashboardWidgetService";
import { PaddleBillingService } from "../app/utils/server/services/PaddleBillingService";
import { DataExportService } from "../app/utils/server/services/DataExportService";
import { TransactionManager } from "../app/utils/server/TransactionManager";
import type { IAppleRefreshTokenRepository } from "../app/utils/server/repositories/interfaces/IAppleRefreshTokenRepository";
import type { IAppleTokenService } from "../app/utils/server/services/interfaces/IAppleTokenService";
import { AppleRefreshTokenRepository } from "../app/utils/server/repositories/AppleRefreshTokenRepository";
import { AppleTokenService } from "../app/utils/server/services/AppleTokenService";
import type { IDevicePushTokenRepository } from "../app/utils/server/repositories/interfaces/IDevicePushTokenRepository";
import type { IPushService } from "../app/utils/server/services/interfaces/IPushService";
import type { IPushChannel } from "../app/utils/server/push/IPushChannel";
import type { IApnsTransport } from "../app/utils/server/push/ApnsTransport";
import { DevicePushTokenRepository } from "../app/utils/server/repositories/DevicePushTokenRepository";
import { PushService } from "../app/utils/server/services/PushService";
import { ApnsLiveActivityChannel } from "../app/utils/server/push/ApnsLiveActivityChannel";
import { ApnsTransport } from "../app/utils/server/push/ApnsTransport";
import type { IBrowserTriggerRepository } from "../app/utils/server/repositories/interfaces/IBrowserTriggerRepository";
import type { IClientAuthorizationCodeRepository } from "../app/utils/server/repositories/interfaces/IClientAuthorizationCodeRepository";
import type { IBrowserTriggerService } from "../app/utils/server/services/interfaces/IBrowserTriggerService";
import type { IClientAuthorizationService } from "../app/utils/server/services/interfaces/IClientAuthorizationService";
import { BrowserTriggerRepository } from "../app/utils/server/repositories/BrowserTriggerRepository";
import { ClientAuthorizationCodeRepository } from "../app/utils/server/repositories/ClientAuthorizationCodeRepository";
import { BrowserTriggerService } from "../app/utils/server/services/BrowserTriggerService";
import { ClientAuthorizationService } from "../app/utils/server/services/ClientAuthorizationService";

/**
 * Every registration the app resolves, by name. `resolve(event, name)`
 * (`server/utils/resolve.ts`) is typed from this map.
 */
export interface AppContainer {
  dayCacheService: DayCacheService;
  importRepository: IImportRepository;
  importService: IImportService;
  apiKeyRepository: IApiKeyRepository;
  bucketRepository: IBucketRepository;
  dayRecordRepository: IDayRecordRepository;
  emailVerificationTokenRepository: IEmailVerificationTokenRepository;
  passwordResetTokenRepository: IPasswordResetTokenRepository;
  accountDeletionTokenRepository: IAccountDeletionTokenRepository;
  emailChangeRequestRepository: IEmailChangeRequestRepository;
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
  exportRepository: IExportRepository;
  browserTriggerRepository: IBrowserTriggerRepository;
  clientAuthorizationCodeRepository: IClientAuthorizationCodeRepository;
  appleRefreshTokenRepository: IAppleRefreshTokenRepository;
  devicePushTokenRepository: IDevicePushTokenRepository;
  apnsTransport: IApnsTransport;
  // One channel for each platform `PushService` can push to.
  apnsLiveActivityChannel: IPushChannel;
  pushService: IPushService;
  apiKeyService: IApiKeyService;
  bucketService: IBucketService;
  flowService: IFlowService;
  goalService: IGoalService;
  goalOverrideService: IGoalOverrideService;
  settingsService: ISettingsService;
  userService: IUserService;
  appleAuthService: IAppleAuthService;
  appleTokenService: IAppleTokenService;
  emailService: IEmailService;
  passwordResetService: IPasswordResetService;
  timezoneService: ITimezoneService;
  percentageService: IPercentageService;
  dayRecordService: IDayRecordService;
  compositeService: ICompositeService;
  entryService: IEntryService;
  reportService: IReportService;
  tagService: ITagService;
  rateLimitService: IRateLimitService;
  dashboardWidgetService: IDashboardWidgetService;
  dataExportService: IDataExportService;
  browserTriggerService: IBrowserTriggerService;
  clientAuthorizationService: IClientAuthorizationService;
  // Bound to one provider here; the rest of the app only sees IBillingService.
  billingService: IBillingService;
  transactionManager: ITransactionManager;
}

/**
 * Registers every repository and service. `server/plugins/01.container.ts`
 * builds the container from this once, when the server starts, through
 * LS Layerbase's `defineContainerPlugin`, and the integration suite builds its
 * own from the same function. The layer's container is strict and injects by
 * parameter name (awilix PROXY mode), and `service()` registers a singleton.
 */
export const registerServices: ContainerSetup<AppContainer> = ({ container, service }) => {
  container.register({
    dayCacheService: service(DayCacheService),
    importRepository: service(ImportRepository),
    importService: service(ImportService),
    apiKeyRepository: service(ApiKeyRepository),
    bucketRepository: service(BucketRepository),
    dayRecordRepository: service(DayRecordRepository),
    emailVerificationTokenRepository: service(EmailVerificationTokenRepository),
    passwordResetTokenRepository: service(PasswordResetTokenRepository),
    accountDeletionTokenRepository: service(AccountDeletionTokenRepository),
    emailChangeRequestRepository: service(EmailChangeRequestRepository),
    entryRepository: service(EntryRepository),
    flowRepository: service(FlowRepository),
    goalRepository: service(GoalRepository),
    goalOverrideRepository: service(GoalOverrideRepository),
    settingsRepository: service(SettingsRepository),
    tagRepository: service(TagRepository),
    timezoneRepository: service(TimezoneRepository),
    userRepository: service(UserRepository),
    dashboardWidgetRepository: service(DashboardWidgetRepository),
    rateLimitViolationRepository: service(RateLimitViolationRepository),
    healthRepository: service(HealthRepository),
    exportRepository: service(ExportRepository),
    browserTriggerRepository: service(BrowserTriggerRepository),
    clientAuthorizationCodeRepository: service(ClientAuthorizationCodeRepository),
    appleRefreshTokenRepository: service(AppleRefreshTokenRepository),
    devicePushTokenRepository: service(DevicePushTokenRepository),
    apnsTransport: service(ApnsTransport),
    apnsLiveActivityChannel: service(ApnsLiveActivityChannel),
    pushService: service(PushService),
    apiKeyService: service(ApiKeyService),
    bucketService: service(BucketService),
    flowService: service(FlowService),
    goalService: service(GoalService),
    goalOverrideService: service(GoalOverrideService),
    settingsService: service(SettingsService),
    userService: service(UserService),
    appleAuthService: service(AppleAuthService),
    appleTokenService: service(AppleTokenService),
    emailService: service(EmailService),
    passwordResetService: service(PasswordResetService),
    timezoneService: service(TimezoneService),
    percentageService: service(PercentageService),
    dayRecordService: service(DayRecordService),
    compositeService: service(CompositeService),
    entryService: service(EntryService),
    reportService: service(ReportService),
    tagService: service(TagService),
    rateLimitService: service(RateLimitService),
    dashboardWidgetService: service(DashboardWidgetService),
    dataExportService: service(DataExportService),
    browserTriggerService: service(BrowserTriggerService),
    clientAuthorizationService: service(ClientAuthorizationService),
    billingService: service(PaddleBillingService),
    transactionManager: service(TransactionManager),
  });
};
