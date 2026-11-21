/** Deliberately independent of the app's models, Vue, Nitro and fetch. */
export type QuickCatalogItem = {
	Id: number;
	Code: string;
	Name: string;
	Deleted?: boolean;
};
export type QuickEntryContext = {
	buckets: readonly QuickCatalogItem[];
	tags: readonly QuickCatalogItem[];
	zone: string;
	/** Unix seconds, supplied by the caller for deterministic parsing. */
	now: number;
	runningFlow?: { StartTime: number } | null;
};
type BucketIntent = {
	BucketId: number;
	BucketCode: string;
	BucketName: string;
	TagIds: number[];
	TagCodes: string[];
	Description: string;
};
export type QuickIntent =
	| ({ Kind: "log"; StartTime: number; EndTime: number } & BucketIntent)
	| ({ Kind: "start" } & BucketIntent)
	| ({
			Kind: "switch";
			SplitTimeAgo: number;
			/** The running timer's start when the command was parsed. */
			ExpectedStartTime: number;
	  } & BucketIntent)
	| {
			Kind: "stop";
			/** The running timer's start when the command was parsed. */
			ExpectedStartTime: number;
	  }
	| { Kind: "navigate"; Path: string; Label: string };
export type QuickEntryResult =
	| { Ok: true; Intent: QuickIntent }
	| { Ok: false; Errors: string[]; Suggestions: string[] };
