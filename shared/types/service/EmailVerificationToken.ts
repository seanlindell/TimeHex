export type EmailVerificationToken = {
    Id: number;
    UserId: number;
    SentTo: string;
    Token: string;
    ExpiresAt: number;
};
