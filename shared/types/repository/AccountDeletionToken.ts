export type AccountDeletionToken = {
    id: number;
    user_id: number;
    token: string;
    expires_at: number;
    active?: boolean;
};
