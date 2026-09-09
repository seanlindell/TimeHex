export type User = {
    id: number;
    username: string;
    email: string;
    email_verified: boolean;
    password: string | null;
    google_id: string | null;
    apple_id: string | null;
    suspended_until: number | null;
    verification_email_sent_at: number | null;
};
