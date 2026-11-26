export interface ImportOptions {
    DateFormat: "yyyy-MM-dd" | "MM/dd/yyyy" | "dd/MM/yyyy" | "dd.MM.yyyy" | "yyyy/MM/dd";
    IncludeClient: boolean;
    Overlap: "reject" | "earlier" | "later";
}
export interface ImportTarget {
    Source: string;
    ExistingId?: number;
    Create?: { name: string; code: string; color: string };
}
export interface ImportInput {
    Csv: string;
    Options: ImportOptions;
    Buckets?: ImportTarget[];
    Tags?: ImportTarget[];
    PreviewDigest?: string;
}
export interface ImportEntry {
    Row: number;
    Fingerprint: string;
    Project: string;
    Tags: string[];
    Description: string;
    StartTime: number;
    EndTime: number;
}
export interface ImportPreview {
    PendingProjects: string[];
    PendingTags: string[];
    Projects: string[];
    Tags: string[];
    Rows: number;
    Ready: number;
    Duplicates: number;
    ErrorCount: number;
    Errors: string[];
    Samples: ImportEntry[];
    Timezone: string;
    EntryFillType: string;
    Digest: string;
    CanCommit: boolean;
}
export interface ImportResult {
    Imported: number;
    Skipped: number;
    CacheRefreshed: boolean;
}
