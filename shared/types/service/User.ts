import type { SubscriptionStatus } from "~~/shared/types/SubscriptionStatus";

export type User = {
    Id: number;
    Username: string;
    Email: string;
    EmailVerified: boolean;
    Password: string | null;
    GoogleId: string | null;
    AppleId: string | null;
    SuspendedUntil: number | null;
    SubscriptionStatus: SubscriptionStatus | null;
    PaidThrough: number | null;
    BillingCustomerId: string | null;
    BillingSubscriptionId: string | null;
    BillingSubscriptionCreatedAt: number | null;
    SubscriptionCancelsAt: number | null;
    SubscriptionResumesAt: number | null;
    SubscriptionUpdatedAt: number | null;
    ComplimentarySince: number | null;
    ComplimentaryUntil: number | null;
    ComplimentaryReason: string | null;
    SessionVersion: number;
};
