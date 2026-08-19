/** Returns tag ids as a stable, duplicate-free set representation. */
export function normalizeTagIds(tagIds: readonly number[]): number[] {
	return [...new Set(tagIds)].sort((left, right) => left - right);
}

/** Compares tag ids by membership, ignoring order and duplicate values. */
export function haveSameTagIds(
	left: readonly number[],
	right: readonly number[],
): boolean {
	const normalizedLeft = normalizeTagIds(left);
	const normalizedRight = normalizeTagIds(right);

	return (
		normalizedLeft.length === normalizedRight.length &&
		normalizedLeft.every((tagId, index) => tagId === normalizedRight[index])
	);
}
