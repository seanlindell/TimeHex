export type ApiKey = {
    Id: number;
    UserId: number;
    Key: string;
    Name: string;
    Permission: "read_only" | "edit";
    CreatedAt: number;
};
