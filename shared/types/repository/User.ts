import type { SubscriptionStatus } from "~~/shared/types/SubscriptionStatus";

export type User = {
    id: number;
    username: string;
    email: string;
    email_verified: boolean;
    password: string | null;
    google_id: string | null;
    apple_id: string | null;
    suspended_until: number | null;
    subscription_status: SubscriptionStatus | null;
    paid_through: number | null;
    billing_customer_id: string | null;
    billing_subscription_id: string | null;
    billing_subscription_created_at: number | null;
    billing_checkout_customer_id: string | null;
    billing_checkout_transaction_id: string | null;
    subscription_cancels_at: number | null;
    subscription_resumes_at: number | null;
    subscription_updated_at: number | null;
    complimentary_since: number | null;
    complimentary_until: number | null;
    complimentary_reason: string | null;
    session_version: number;
};
