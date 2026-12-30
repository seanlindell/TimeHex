import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLIENT_ROUTES, isPublicApiRoute } from "~~/server/utils/publicApiSpec";
import { API_VERSION } from "~~/shared/api/changelog";
import type { OpenApiSchema, RouteOpenApiMeta } from "~~/shared/types/openApi";
import {
	CONTRACT_FILE,
	contractChanges,
	currentContract,
	recordingRefusal,
	type RecordedContract,
} from "./apiContract";
import { routeFiles } from "./extractRouteMeta";

describe("the recorded API contract", () => {
	const recorded = JSON.parse(readFileSync(CONTRACT_FILE, "utf8")) as RecordedContract;

	it("matches the routes, so no change to the API goes without a version", () => {
		expect(
			contractChanges(recorded.contract, currentContract()),
			"The shape of the API changed. Describe it in shared/api/changelog.ts, then run `pnpm api:contract`",
		).toEqual([]);
	});

	it("was recorded for the current version", () => {
		expect(recorded.version, "Run `pnpm api:contract`").toBe(API_VERSION);
	});
});

/** The source of each client TimeHex ships, without its tests. The Android app joins when it is merged. */
const CLIENT_SOURCES = [
	"ios/TimeHex",
	"ios/TimeHexShared",
	"ios/TimeHexWidgets",
	"ios/TimeHexSafari",
	"extension/lib",
	"extension/entrypoints",
	"android/app/src/main",
];

function sourceFiles(directory: string): string[] {
	if (!existsSync(directory)) return [];
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) return sourceFiles(path);
		return /\.(swift|kt|ts|vue)$/.test(entry.name) ? [path] : [];
	});
}

describe("the internal routes clients call", () => {
	const internal = routeFiles().filter((file) => !isPublicApiRoute(file.route));
	const listedPaths = new Set([...CLIENT_ROUTES].map((entry) => entry.split(" ")[1]!));
	const source = CLIENT_SOURCES.flatMap(sourceFiles).map((path) => readFileSync(path, "utf8")).join("\n");

	/**
	 * How the clients' sources name a route: the apps write `get("auth/token")`
	 * or `postAction("auth/token")`, the extension `"POST", "/api/auth/token"`,
	 * either path possibly in a template string. A bare `auth/token` is a
	 * comment. The method is null where the text before the path names none.
	 */
	function calls(route: string): (string | null)[] {
		const path = route.replace(/^\/api\//, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		return [...source.matchAll(new RegExp(`(?:"|["\`]?/api/)${path}(?=["\`?])`, "g"))].map((match) => {
			const before = source.slice(Math.max(0, match.index - 80), match.index);
			const method = /\b(get|post)\w*(?:<[^()]*>)?\(\s*$/.exec(before)?.[1] ?? /"([A-Z]+)",\s*$/.exec(before)?.[1];
			return method?.toUpperCase() ?? null;
		});
	}

	const called = [...new Set(internal.map((file) => file.route))]
		.map((route) => ({ route, methods: calls(route) }))
		.filter(({ methods }) => methods.length > 0);

	it("are all in CLIENT_ROUTES", () => {
		const paths = called.map(({ route }) => route);
		expect(paths).toContain("/api/auth/token");
		expect(paths).toContain("/api/auth/clienttoken");
		expect(paths.filter((route) => !listedPaths.has(route))).toEqual([]);
	});

	it("are listed for each method they are called with", () => {
		const requests = called.flatMap(({ route, methods }) =>
			[...new Set(methods)].filter((method) => method != null).map((method) => `${method} ${route}`));

		// One of each way of writing a call, so a pattern that stops matching fails here.
		expect(requests).toEqual(expect.arrayContaining([
			"GET /api/user/settings",
			"POST /api/user/settings",
			"POST /api/auth/signup",
			"POST /api/auth/clienttoken",
			"GET /api/user/day-bounds",
		]));
		expect(requests.filter((request) => !CLIENT_ROUTES.has(request))).toEqual([]);
	});

	it("all exist", () => {
		const routes = new Set(internal.map((file) => `${(file.method ?? "get").toUpperCase()} ${file.route}`));
		expect([...CLIENT_ROUTES].filter((entry) => !routes.has(entry))).toEqual([]);
	});
});

describe("currentContract", () => {
	const contractOf = (openAPI: RouteOpenApiMeta, route = "/api/tag/one") =>
		currentContract([{ route, method: "post", meta: { openAPI } }]);
	const bodyOf = (schema: OpenApiSchema): RouteOpenApiMeta =>
		({ requestBody: { content: { "application/json": { schema } } } });

	it("ignores wording and the order of names", () => {
		const before = contractOf({
			...bodyOf({ type: "object", required: ["a", "b"], properties: { a: { type: "string", description: "Old" }, b: { type: "string" } } }),
			tags: ["Tags"],
			summary: "Old",
		});
		const after = contractOf({
			...bodyOf({ type: "object", required: ["b", "a"], properties: { b: { type: "string" }, a: { type: "string", description: "New" } } }),
			tags: ["Other"],
			summary: "New",
		});
		expect(contractChanges(before, after)).toEqual([]);
	});

	it("sees a field called description", () => {
		const before = contractOf(bodyOf({ properties: { description: { type: "string" } } }));
		const after = contractOf(bodyOf({ properties: { description: { type: "integer" } } }));
		expect(contractChanges(before, after)).toHaveLength(1);
		expect(contractChanges(before, after)[0]).toContain("properties › description › type: \"string\" → \"integer\"");
	});

	it("sees a new enum value, a new required field and a removed field", () => {
		const before = contractOf(bodyOf({ required: ["a"], properties: { a: { enum: ["x"] }, b: { type: "string" } } }));
		const after = contractOf(bodyOf({ required: ["a", "c"], properties: { a: { enum: ["x", "y"] }, c: { type: "string" } } }));
		expect(contractChanges(before, after).map((change) => change[0]).sort()).toEqual(["+", "-", "~", "~"]);
	});

	it("covers a client's internal route, and no other internal route", () => {
		const covered = contractOf({ summary: "s" }, "/api/auth/token") as { paths: object };
		const uncovered = contractOf({ summary: "s" }, "/api/auth/login") as { paths: object };
		expect(Object.keys(covered.paths)).toEqual(["/api/auth/token"]);
		expect(Object.keys(uncovered.paths)).toEqual([]);
	});
});

describe("recordingRefusal", () => {
	const released: RecordedContract = { version: 3, contract: { a: 1 } };

	it("refuses a changed shape under a released version", () => {
		expect(recordingRefusal(released, { version: 3, contract: { a: 2 } })).toContain("version 4");
	});

	it("refuses to go back", () => {
		expect(recordingRefusal(released, { version: 2, contract: { a: 1 } })).toContain("lower");
	});

	it("accepts a new version, an unchanged shape and a first recording", () => {
		expect(recordingRefusal(released, { version: 4, contract: { a: 2 } })).toBeNull();
		expect(recordingRefusal(released, { version: 3, contract: { a: 1 } })).toBeNull();
		expect(recordingRefusal(null, { version: 1, contract: { a: 1 } })).toBeNull();
	});
});
