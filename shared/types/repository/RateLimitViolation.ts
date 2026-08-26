/** What a rate-limit key identifies. Mirrors the `rate_limit_key_type` enum. */
export type RateLimitKeyType = "ip" | "email" | "user";

export type RateLimitViolation = {
    id: number;
    action: string;
    key: string;
    key_type: RateLimitKeyType;
    source_ip: string | null;
    occurred_at: number;
};
