/**
 * The colour of a goal-completion percentage, for anything drawn in the DOM.
 *
 * One hue, not a spectrum: a day that met none of its goals is the quiet line
 * grey, a day that met all of them is the brand green, and everything between
 * is a mix of the two. Returned as a CSS expression over the theme variables,
 * so the same call is right in light and dark mode without knowing which.
 */
export default function completionColor(value: number): string {
	const percentage = clampPercentage(value);
	return `color-mix(in oklab, var(--ui-primary) ${percentage}%, var(--ui-border-accented))`;
}

/** The two ends of the ramp as concrete colours, per mode (see assets/css/main.css). */
const RAMP = {
	light: { from: [0xd2, 0xd7, 0xde], to: [0x0e, 0x7c, 0x5b] },
	dark: { from: [0x36, 0x3c, 0x46], to: [0x3d, 0xd5, 0x98] },
} as const;

/**
 * The same ramp as a hex colour, for a canvas (echarts), which cannot resolve
 * a CSS variable and so has to be told which mode it is painting in.
 */
export function completionHex(value: number, dark: boolean): string {
	const factor = clampPercentage(value) / 100;
	const { from, to } = dark ? RAMP.dark : RAMP.light;

	return `#${from
		.map((channel, index) => Math.round(channel + (to[index]! - channel) * factor))
		.map((channel) => channel.toString(16).padStart(2, "0"))
		.join("")}`;
}

function clampPercentage(value: number): number {
	return Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
}
