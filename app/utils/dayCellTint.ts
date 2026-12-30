import type { DayCompletionStyle } from "~~/shared/utils/dayCompletionStyle";
import getGradientColor from "./getGradientColor";

/** The background and border a tinted calendar day gets; nothing for the other styles. */
export function dayCellTint(style: DayCompletionStyle, percentage: number | null | undefined): Record<string, string> {
	if (percentage == null) return {};
	const colour = getGradientColor(percentage);
	const tint = `color-mix(in oklab, ${colour} 12%, transparent)`;
	if (style === "tint") return { backgroundColor: tint };
	if (style === "tint_border") return { backgroundColor: tint, borderColor: colour };
	return {};
}
