import type { EntryView } from "./EntryView";

export type QueryResultView = {
    Query: EntryView[];
    EntryCount: number;
    TotalDuration: number;
    FormattedDuration: string;
};
