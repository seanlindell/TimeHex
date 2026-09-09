export type User = {
    Id: number;
    Username: string;
    Email: string;
    EmailVerified: boolean;
    Password: string | null;
    GoogleId: string | null;
    AppleId: string | null;
    SuspendedUntil: number | null;
    VerificationEmailSentAt: number | null;
};
