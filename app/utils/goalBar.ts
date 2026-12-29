/**
 * How a goal's bar is drawn: how far it is filled and where its bounds are
 * marked, all as percentages. The track runs a little past a maximum, so a day
 * that goes over it shows by how much.
 */
export function goalBar(duration: number, min: number | null, max: number | null): { fill: number; marks: number[] } {
	const scale = Math.max(duration, (max ?? min ?? 0) * (max != null ? 1.15 : 1), 1);
	return {
		fill: Math.min(100, (duration / scale) * 100),
		marks: [...new Set([min, max])]
			.filter((bound): bound is number => bound != null && bound > 0 && bound < scale)
			.map((bound) => (bound / scale) * 100),
	};
}
