/** Less than this is two clock times touching (a minute typed, a second tracked), not two things at once. */
const TOUCHING_SECONDS = 60;

/**
 * Where to draw entries that may overlap: entries that share time each get a
 * lane of their own, the earliest in lane 0, and `lanes` is how many that
 * stretch of the day needs. An entry on its own has the one lane.
 */
export function overlapLanes(entries: readonly { id: number; start: number; end: number }[]): Map<number, { lane: number; lanes: number }> {
	const placed = new Map<number, { lane: number; lanes: number }>();
	/** The stretch being laid out: who is in which lane, and when each lane is free again. */
	let stretch: { id: number; lane: number }[] = [];
	let freeAt: number[] = [];
	const finish = () => {
		for (const { id, lane } of stretch) placed.set(id, { lane, lanes: freeAt.length });
		stretch = [];
		freeAt = [];
	};

	for (const entry of [...entries].sort((a, b) => a.start - b.start || b.end - a.end)) {
		const isFree = (end: number) => end - entry.start < TOUCHING_SECONDS;
		if (freeAt.every(isFree)) finish();
		const free = freeAt.findIndex(isFree);
		const lane = free === -1 ? freeAt.length : free;
		freeAt[lane] = Math.max(freeAt[lane] ?? 0, entry.end);
		stretch.push({ id: entry.id, lane });
	}
	finish();
	return placed;
}
