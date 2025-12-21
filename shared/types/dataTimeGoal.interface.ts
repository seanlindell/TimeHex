export interface dataTimeGoalType {
    id: number;
    name: string;
    code: string;
    weight: number;
    color: string;
    user_id: number;
    favorite: boolean;
    buckets: (number | undefined)[];
}