/**
 * How a day's goal-completion percentage is drawn on the month calendar.
 * A per-account choice (`settings.day_completion_style`), because the app's
 * completion gradient is fully saturated and how much of it a reader wants
 * in a 42-cell grid is a matter of taste.
 */
export const DAY_COMPLETION_STYLE_VALUES = [
	"dot",
	"corner_dot",
	"bar",
	"blocks",
	"ticks",
	"underline",
	"top_stripe",
	"left_rail",
	"tint",
	"tint_border",
	"colored_text",
] as const;

export type DayCompletionStyle = (typeof DAY_COMPLETION_STYLE_VALUES)[number];

export const DEFAULT_DAY_COMPLETION_STYLE: DayCompletionStyle = "dot";

/** Options for the settings page, in the order they are offered. */
export const DAY_COMPLETION_STYLE_OPTIONS: { value: DayCompletionStyle; label: string }[] = [
	{ value: "dot", label: "Dot before the number" },
	{ value: "corner_dot", label: "Dot in the corner" },
	{ value: "bar", label: "Bar under the number" },
	{ value: "blocks", label: "Five blocks" },
	{ value: "ticks", label: "Ten ticks" },
	{ value: "underline", label: "Marker underline" },
	{ value: "top_stripe", label: "Stripe along the top" },
	{ value: "left_rail", label: "Rail up the left side" },
	{ value: "tint", label: "Tinted day" },
	{ value: "tint_border", label: "Tinted day with a coloured border" },
	{ value: "colored_text", label: "Coloured percentage" },
];

export function isDayCompletionStyle(value: unknown): value is DayCompletionStyle {
	return typeof value === "string" && (DAY_COMPLETION_STYLE_VALUES as readonly string[]).includes(value);
}
