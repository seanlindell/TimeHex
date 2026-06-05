export type PasswordResetToken = {
    Id: number;
    UserId: number;
    Token: string;
    ExpiresAt: number;
};
