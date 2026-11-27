import { ImportValidationError } from "./toggl";
import { validateCatalogIdentity, catalogIdentityErrors } from "~~/shared/utils/catalogValidation";
import type { ImportEntry, ImportTarget } from "~~/shared/types/view/ImportView";
import type { CatalogIdentity } from "~~/shared/utils/catalogValidation";

export type PlannedTarget = { Source: string; ExistingId?: number; Create?: CatalogIdentity };
export function planTargets(sources: string[], targets: unknown, existing: { id: number; code: string }[], needed = new Set(sources)): PlannedTarget[] {
    if (!Array.isArray(targets) || targets.length !== sources.length) throw new ImportValidationError("Map every source to an existing item or a new one.");
    const sourceSet = new Set(sources), seen = new Set<string>(), codes = new Set(existing.map((r) => r.code.toUpperCase()));
    return targets.map((raw: unknown) => {
        if (!raw || typeof raw !== "object") throw new ImportValidationError("Invalid mapping.");
        const target = raw as ImportTarget;
        if (!sourceSet.has(target.Source) || seen.has(target.Source)) throw new ImportValidationError("Unknown or repeated source mapping.");
        seen.add(target.Source);
        if (target.ExistingId !== undefined) {
            if (target.Create !== undefined || !Number.isInteger(target.ExistingId)) throw new ImportValidationError("Invalid mapping.");
            // A duplicate-only source writes nothing, so an item deleted since it
            // was matched must not block the rest; its mapping is hidden on the page.
            if (needed.has(target.Source) && !existing.some((r) => r.id === target.ExistingId)) throw new ImportValidationError("Mapped item is unavailable or belongs to another account.");
            return { Source: target.Source, ExistingId: target.ExistingId };
        }
        // A duplicate-only source creates nothing. Keep valid identities normalized
        // for stable retry digests, but do not demand a new code for an unused item.
        if (!needed.has(target.Source)) return {
            Source: target.Source,
            Create: target.Create && typeof target.Create === "object" ? catalogIdentityErrors(target.Create).identity : undefined,
        };
        if (!target.Create || typeof target.Create !== "object") throw new ImportValidationError("Provide a new name, code and color.");
        const result = validateCatalogIdentity(target.Create);
        if (result.error) throw new ImportValidationError(result.error);
        const identity = result.identity!;
        if (needed.has(target.Source) && codes.has(identity.code)) throw new ImportValidationError(`Code ${identity.code} is already used. Choose another code or map to the existing item.`);
        if (needed.has(target.Source)) codes.add(identity.code);
        return { Source: target.Source, Create: identity };
    });
}
export function sourcesFor(entries: ImportEntry[]) {
    return {
        Projects: [...new Set(entries.map((r) => r.Project))].sort(),
        Tags: [...new Set(entries.flatMap((r) => r.Tags))].sort(),
    };
}
