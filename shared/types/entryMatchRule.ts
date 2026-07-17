/** How the custom entry query combines its bucket and tag filters.
 * An empty bucket or tag list drops that side of the rule, so the other side
 * (or nothing) is all that constrains the query. */
export const entryMatchRules = [
	"bucket_or_all_tags",
	"bucket_or_any_tags",
	"bucket_and_all_tags",
	"bucket_and_any_tags",
] as const;

export type EntryMatchRule = (typeof entryMatchRules)[number];
