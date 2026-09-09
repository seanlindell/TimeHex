/**
 * True when both lists hold the same distinct ids, ignoring order and repeats.
 *
 * Tag selections compare as sets: reordering the same tags, or listing one
 * twice, is not a change. Comparing lengths alone misses a same-count swap
 * (one tag exchanged for another), so compare membership.
 */
export function sameIdSet(a: readonly number[], b: readonly number[]): boolean {
	const setA = new Set(a);
	const setB = new Set(b);

	if (setA.size !== setB.size) return false;

	for (const id of setA) {
		if (!setB.has(id)) return false;
	}

	return true;
}
