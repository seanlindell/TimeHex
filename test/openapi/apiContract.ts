import { join } from "node:path";
import { buildPublicApiSpec } from "~~/server/utils/publicApiSpec";
import { handlersFromRouteFiles } from "./extractRouteMeta";

/**
 * The shape of the API that clients depend on, recorded in `apiContract.json`
 * so that a change to it cannot go unnoticed: every public route plus the
 * internal ones TimeHex's own clients call (`CLIENT_ROUTES`), without the
 * prose. `pnpm api:contract` writes the file, and `apiContract.test.ts` fails
 * when it is out of date.
 *
 * It sees what the routes declare in `defineRouteMeta`, not what their code
 * returns, so it is only as good as that metadata.
 */

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type RecordedContract = { version: number; contract: Json };

export const CONTRACT_FILE = join("test", "openapi", "apiContract.json");

/** Wording and grouping: free to change without a new API version. */
const PROSE_KEYS = new Set(["description", "summary", "example", "examples", "tags", "title"]);

/** Objects whose keys are names somebody chose, where `description` is a field and not prose. */
const NAME_MAPS = new Set(["properties", "schemas", "parameters", "responses", "securitySchemes"]);

/** Lists whose order means nothing. */
const UNORDERED_LISTS = new Set(["required", "enum", "type"]);

function shapeOf(value: unknown, key = "", isNameMap = false): Json {
	if (Array.isArray(value)) {
		const items = value.map((item) => shapeOf(item));
		if (key === "parameters") return items.sort(byText);
		return UNORDERED_LISTS.has(key) ? items.sort(byText) : items;
	}
	if (value == null || typeof value !== "object") return (value ?? null) as Json;

	const shape: { [key: string]: Json } = {};
	for (const name of Object.keys(value).sort()) {
		if (!isNameMap && PROSE_KEYS.has(name)) continue;
		// Inside a name map a key is only a name, so `properties.properties`
		// is a field called "properties" and not another map.
		shape[name] = shapeOf((value as Record<string, unknown>)[name], isNameMap ? "" : name, !isNameMap && NAME_MAPS.has(name));
	}
	return shape;
}

function byText(a: Json, b: Json): number {
	const [left, right] = [JSON.stringify(a), JSON.stringify(b)];
	return left < right ? -1 : left > right ? 1 : 0;
}

/** The contract the route files declare now. */
export function currentContract(handlers = handlersFromRouteFiles()): Json {
	const { paths, components } = buildPublicApiSpec(handlers, { includeClientRoutes: true });
	// `components` first and `paths` second are name maps in their own right.
	return { components: shapeOf(components), paths: shapeOf(paths, "", true) };
}

function leaves(value: Json, path: string, into: Map<string, string>): Map<string, string> {
	const isEmpty = value == null || typeof value !== "object" || Object.keys(value).length === 0;
	if (isEmpty || Array.isArray(value)) into.set(path, JSON.stringify(value));
	else for (const [key, child] of Object.entries(value)) leaves(child, path === "" ? key : `${path} › ${key}`, into);
	return into;
}

/** What differs between two contracts, one line per value; empty when they are the same. */
export function contractChanges(before: Json, after: Json): string[] {
	const old = leaves(before, "", new Map());
	const now = leaves(after, "", new Map());
	return [
		...[...old].filter(([path]) => !now.has(path)).map(([path, value]) => `- ${path}: ${value}`),
		...[...old].filter(([path, value]) => now.has(path) && now.get(path) !== value)
			.map(([path, value]) => `~ ${path}: ${value} → ${now.get(path)}`),
		...[...now].filter(([path]) => !old.has(path)).map(([path, value]) => `+ ${path}: ${value}`),
	];
}

/**
 * Why `next` may not be recorded, or null when it may. `released` is the
 * contract on the main branch: a shape that has been released under a version
 * number is final, while a version this branch adds can still change.
 */
export function recordingRefusal(released: RecordedContract | null, next: RecordedContract): string | null {
	if (released == null) return null;
	if (next.version < released.version) {
		return `API version ${next.version} is lower than version ${released.version} on the main branch.`;
	}
	if (next.version === released.version && contractChanges(released.contract, next.contract).length > 0) {
		return `The API changed, but it is still version ${next.version}, which is already on the main branch. Add an entry for version ${next.version + 1} to shared/api/changelog.ts first.`;
	}
	return null;
}
