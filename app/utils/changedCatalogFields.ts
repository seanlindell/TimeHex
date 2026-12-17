type Identity = { name?: string | undefined; code?: string | undefined; color?: string | undefined };

/**
 * The name, code and color a catalog form (bucket, tag) sends on an edit: only
 * those changed since the form opened. The server keeps an omitted field as
 * stored, so a rename on one device cannot put back a color another device
 * changed in the meantime (#292). With nothing to compare against (`opened`
 * null), every field is sent.
 */
export function changedCatalogFields(current: Identity, opened: Identity | null): Identity {
	const changed: Identity = {};
	for (const field of ["name", "code", "color"] as const) {
		if (opened == null || current[field] !== opened[field]) changed[field] = current[field];
	}
	return changed;
}
