export type ApiKey = {
    id: number;
    user_id: number;
    key: string;
    name: string;
    permission: "read_only" | "edit";
    created_at: number;
};
