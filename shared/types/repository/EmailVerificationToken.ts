export type EmailVerificationToken = {
    id: number;
    user_id: number;
    sent_to: string;
    token: string;
    expires_at: number;
    active?: boolean;
};
