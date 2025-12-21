export interface dataGoalStatusType {
    name: string;
    code: string;
    color: string;
    min: number | null;
    max: number | null;
    status: string;
    complete: boolean;
    duration: number;
    formattedDuration: string;
}