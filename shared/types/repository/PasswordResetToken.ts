export type PasswordResetToken = {
    id: number;
    user_id: number;
    token: string;
    expires_at: number;
    active?: boolean;
};
