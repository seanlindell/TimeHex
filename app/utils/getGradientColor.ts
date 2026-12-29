type Rgb = readonly [number, number, number];

// Red, orange, yellow, green, cyan: the app's completion colours, a stop every 25%.
const BRIGHT: readonly Rgb[] = [[255, 0, 0], [255, 165, 0], [255, 255, 0], [0, 255, 0], [45, 237, 255]];
// The same hues, deep enough to stand on white: 3:1 or better at every stop.
const DEEP: readonly Rgb[] = [[220, 38, 38], [229, 90, 10], [186, 130, 0], [22, 155, 70], [8, 145, 178]];

/** The colour of a completion percentage, as hex: bright for a dark background, deep for a light one. */
export default function getGradientColor(value: number, background: "light" | "dark" = "dark") {
	const stops = background === "light" ? DEEP : BRIGHT;
	const position = Math.max(0, Math.min(100, value)) / 25;
	const index = Math.min(Math.floor(position), stops.length - 2);
	const from = stops[index]!;
	const to = stops[index + 1]!;
	return "#" + from.map((channel, i) => Math.round(channel + (to[i]! - channel) * (position - index)).toString(16).padStart(2, "0")).join("");
}

/**
 * The same colour for a `style` or an SVG attribute, following the colour
 * mode. Both are in the string and `--th-score-light` (main.css) picks one,
 * because the server cannot know the mode.
 */
export function scoreColor(value: number): string {
	return `color-mix(in srgb, ${getGradientColor(value, "light")} var(--th-score-light), ${getGradientColor(value)})`;
}
