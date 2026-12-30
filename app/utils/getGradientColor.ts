type Rgb = readonly [number, number, number];

// Red, orange, yellow, green, cyan: the app's completion colours, a stop every 25%.
const STOPS: readonly Rgb[] = [[255, 0, 0], [255, 165, 0], [255, 255, 0], [0, 255, 0], [45, 237, 255]];

/** The colour of a completion percentage, as hex. The same in light and dark mode, and in the iOS app. */
export default function getGradientColor(value: number) {
	const position = Math.max(0, Math.min(100, value)) / 25;
	const index = Math.min(Math.floor(position), STOPS.length - 2);
	const from = STOPS[index]!;
	const to = STOPS[index + 1]!;
	return "#" + from.map((channel, i) => Math.round(channel + (to[i]! - channel) * (position - index)).toString(16).padStart(2, "0")).join("");
}
