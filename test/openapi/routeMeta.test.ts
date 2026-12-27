import { describe, expect, it } from "vitest";
import {
	buildPublicApiSpec,
	isClientRoute,
	isPublicApiRoute,
	PUBLIC_API_TAGS,
} from "~~/server/utils/publicApiSpec";
import { WIDGET_TYPES } from "~~/shared/widgets/catalog";
import type { OpenApiComponents } from "~~/shared/types/openApi";
import {
	extractRouteMeta,
	handlersFromRouteFiles,
	routeFiles,
} from "./extractRouteMeta";

/**
 * The route files are the documentation (#217): these fail when a public route
 * has no metadata, when an internal one no client calls has some, or when the
 * metadata would not survive Nitro's extraction or points at a schema nobody defines.
 */

const files = routeFiles();
const publicFiles = files.filter((file) => isPublicApiRoute(file.route));
const internalFiles = files.filter((file) => !isPublicApiRoute(file.route));
/** Internal, but TimeHex's own clients call them: described for the recorded contract, never published. */
const clientFiles = internalFiles.filter((file) => isClientRoute(file.route, file.method));

function refsIn(value: unknown): string[] {
	if (Array.isArray(value)) return value.flatMap(refsIn);
	if (value == null || typeof value !== "object") return [];
	return Object.entries(value).flatMap(([key, child]) =>
		key === "$ref" && typeof child === "string" ? [child] : refsIn(child),
	);
}

describe("route metadata", () => {
	it("documents every allowed dashboard widget type", () => {
		const spec = buildPublicApiSpec(handlersFromRouteFiles());
		expect(spec.components.schemas?.WidgetType?.enum?.slice().sort()).toEqual([...WIDGET_TYPES].sort());
	});

	it("finds both kinds of route", () => {
		expect(publicFiles.length).toBeGreaterThan(40);
		expect(internalFiles.map((file) => file.route)).toContain(
			"/api/billing/webhook",
		);
	});

	it.each(publicFiles.map((file) => [file.file, file]))(
		"%s documents itself",
		(_, file) => {
			const meta = extractRouteMeta(file);
			expect(
				meta?.openAPI,
				`${file.file} has no defineRouteMeta({ openAPI }); add one, or list its prefix as internal in server/utils/publicApiSpec.ts`,
			).toBeDefined();
			expect(meta?.openAPI?.summary).toBeTruthy();
			expect(meta?.openAPI?.tags).toHaveLength(1);
			expect(PUBLIC_API_TAGS.map((tag) => tag.name)).toContain(
				meta?.openAPI?.tags?.[0],
			);
		},
	);

	it.each(clientFiles.map((file) => [file.file, file]))(
		"%s describes itself for the contract",
		(_, file) => {
			const meta = extractRouteMeta(file)?.openAPI;
			expect(meta?.summary, `${file.file} is in CLIENT_ROUTES but has no defineRouteMeta({ openAPI })`).toBeTruthy();
			expect(meta?.responses).toBeDefined();
			expect(meta?.tags, "Tags are for the public documentation").toBeUndefined();
		},
	);

	it.each(internalFiles.filter((file) => !clientFiles.includes(file)).map((file) => [file.file, file]))(
		"%s stays undocumented",
		(_, file) => {
			expect(file.source).not.toContain("defineRouteMeta(");
		},
	);

	it("defines each shared schema once", () => {
		const definedBy = new Map<string, string>();
		for (const file of [...publicFiles, ...clientFiles]) {
			const components =
				extractRouteMeta(file)?.openAPI?.$global?.components ?? {};
			for (const section of Object.keys(
				components,
			) as (keyof OpenApiComponents)[]) {
				for (const name of Object.keys(components[section] ?? {})) {
					const key = `${section}/${name}`;
					expect(
						definedBy.get(key),
						`${key} is defined in both ${definedBy.get(key)} and ${file.file}`,
					).toBeUndefined();
					definedBy.set(key, file.file);
				}
			}
		}
	});

	it("never pairs a nullable type with an enum that leaves null out", () => {
		// In OpenAPI 3.1 `enum` constrains the value on its own, so
		// `{ type: ["string", "null"], enum: ["a"] }` rejects null. Nitro drops
		// `null` from arrays, so the nullable form is a `oneOf` with a null branch.
		const offenders: string[] = [];
		const visit = (value: unknown, where: string): void => {
			if (Array.isArray(value))
				return value.forEach((child, index) =>
					visit(child, `${where}[${index}]`),
				);
			if (value == null || typeof value !== "object") return;
			const schema = value as { type?: unknown; enum?: unknown[] };
			if (
				Array.isArray(schema.type) &&
				schema.type.includes("null") &&
				Array.isArray(schema.enum) &&
				!schema.enum.includes(null)
			) {
				offenders.push(where);
			}
			for (const [key, child] of Object.entries(value))
				visit(child, `${where}.${key}`);
		};
		for (const file of [...publicFiles, ...clientFiles]) visit(extractRouteMeta(file), file.file);
		expect(offenders).toEqual([]);
	});

	it.each([
		["the public spec", false],
		["the contract", true],
	])("builds %s with every $ref resolved", (_, includeClientRoutes) => {
		const spec = buildPublicApiSpec(handlersFromRouteFiles(), { includeClientRoutes });
		const operations = Object.values(spec.paths).flatMap((methods) =>
			Object.values(methods),
		);
		expect(operations).toHaveLength(publicFiles.length + (includeClientRoutes ? clientFiles.length : 0));

		const components = spec.components as Record<
			string,
			Record<string, unknown> | undefined
		>;
		for (const ref of new Set(refsIn(spec))) {
			const [hash, section, kind, name] = ref.split("/");
			expect([hash, section], ref).toEqual(["#", "components"]);
			expect(components[kind!]?.[name!], `${ref} is not defined`).toBeDefined();
		}
	});
});

describe("buildPublicApiSpec", () => {
	const openAPI = (tag: string, summary: string) => ({
		openAPI: { tags: [tag], summary },
	});

	it("keeps only public /api routes that declare metadata", () => {
		const spec = buildPublicApiSpec([
			{
				route: "/api/bucket/all",
				method: "get",
				meta: openAPI("Buckets", "all"),
			},
			{ route: "/api/bucket/undocumented", method: "get", meta: null },
			{
				route: "/api/user/settings",
				method: "get",
				meta: openAPI("Buckets", "internal"),
			},
			{
				route: "/api/billing/webhook",
				method: "post",
				meta: openAPI("Billing", "webhook"),
			},
			{
				route: "/api/_auth/session",
				method: "get",
				meta: openAPI("Buckets", "module"),
			},
			{
				route: "/openapi.json",
				method: "get",
				meta: openAPI("Buckets", "outside /api"),
			},
		]);
		expect(Object.keys(spec.paths)).toEqual(["/api/bucket/all"]);
		expect(spec.tags.map((tag) => tag.name)).toEqual(["Buckets"]);
	});

	it("leaves out the internal routes clients call, metadata or not", () => {
		const spec = buildPublicApiSpec(handlersFromRouteFiles());
		expect(clientFiles.length).toBeGreaterThan(10);
		for (const file of clientFiles) expect(spec.paths).not.toHaveProperty([file.route]);
		expect(spec.components.schemas).not.toHaveProperty("NewApiKey");
	});

	it("declares no authentication failures on a route that needs none", () => {
		const spec = buildPublicApiSpec(handlersFromRouteFiles());
		const version = spec.paths["/api/version"]?.get;
		expect(version?.security).toEqual([]);
		expect(Object.keys(version?.responses ?? {})).toEqual(["200"]);
	});

	it("infers path parameters, letting the route's own declaration win", () => {
		const spec = buildPublicApiSpec([
			{ route: "/api/tag/:id", method: "get", meta: openAPI("Tags", "one") },
			{
				route: "/api/goal/:id",
				method: "get",
				meta: {
					openAPI: {
						tags: ["Goals"],
						summary: "one",
						parameters: [
							{
								name: "id",
								in: "path",
								required: true,
								description: "Goal ID",
							},
						],
					},
				},
			},
		]);
		expect(spec.paths["/api/tag/{id}"]?.get?.parameters).toEqual([
			{ name: "id", in: "path", required: true, schema: { type: "string" } },
		]);
		expect(spec.paths["/api/goal/{id}"]?.get?.parameters).toEqual([
			{ name: "id", in: "path", required: true, description: "Goal ID" },
		]);
	});

	it("orders GETs before POSTs, listed tags first, and treats a method-less route as GET", () => {
		const spec = buildPublicApiSpec([
			{
				route: "/api/zzz/create",
				method: "post",
				meta: openAPI("Brand new", "create"),
			},
			{
				route: "/api/tag/create",
				method: "post",
				meta: openAPI("Tags", "create"),
			},
			{
				route: "/api/tag/all",
				method: undefined,
				meta: openAPI("Tags", "all"),
			},
			{
				route: "/api/bucket/all",
				method: "get",
				meta: openAPI("Buckets", "all"),
			},
		]);
		expect(Object.keys(spec.paths)).toEqual([
			"/api/bucket/all",
			"/api/tag/all",
			"/api/tag/create",
			"/api/zzz/create",
		]);
		expect(Object.keys(spec.paths["/api/tag/all"]!)).toEqual(["get"]);
		expect(spec.tags.map((tag) => tag.name)).toEqual([
			"Buckets",
			"Tags",
			"Brand new",
		]);
	});

	it("merges $global components, first definition kept, and adds the auth responses", () => {
		const spec = buildPublicApiSpec([
			{
				route: "/api/a",
				method: "get",
				meta: {
					openAPI: {
						tags: ["Tags"],
						summary: "a",
						$global: { components: { schemas: { Thing: { type: "string" } } } },
					},
				},
			},
			{
				route: "/api/b",
				method: "get",
				meta: {
					openAPI: {
						tags: ["Tags"],
						summary: "b",
						$global: {
							components: { schemas: { Thing: { type: "integer" } } },
						},
					},
				},
			},
		]);
		expect(spec.components.schemas?.Thing).toEqual({ type: "string" });
		expect(spec.components.schemas?.ActionResult).toBeDefined();
		expect(spec.paths["/api/a"]?.get).not.toHaveProperty("$global");
		expect(spec.paths["/api/a"]?.get?.responses?.["401"]).toEqual({
			$ref: "#/components/responses/Unauthorized",
		});
		// A GET has no body for the cap to refuse.
		expect(spec.paths["/api/a"]?.get?.responses).not.toHaveProperty("413");
	});

	it("declares 204 No Content without a body on all nine bare-null routes (PLAT-5, API-3)", () => {
		const spec = buildPublicApiSpec(handlersFromRouteFiles());
		const routes: [string, string][] = [
			["/api/bucket/{id}", "get"],
			["/api/bucket/deleteimpact/{id}", "get"],
			["/api/entry/{id}", "get"],
			["/api/entry/delete", "post"],
			["/api/tag/{id}", "get"],
			["/api/goal/{id}", "get"],
			["/api/goaloverride/{id}", "get"],
			["/api/record/{day}", "get"],
			["/api/composite/day", "get"],
		];

		for (const [path, method] of routes) {
			const responses = spec.paths[path]?.[method]?.responses;
			expect(responses?.["204"], `${method.toUpperCase()} ${path} missing 204`).toBeDefined();
			expect(responses?.["204"]?.content, `${method.toUpperCase()} ${path} 204 must not declare a body`).toBeUndefined();
			const okSchema = responses?.["200"]?.content?.["application/json"]?.schema;
			expect(okSchema?.oneOf, `${method.toUpperCase()} ${path} 200 should not include a null branch`).toBeUndefined();
		}
	});

	it("documents GET /api/flow/current TextVersion using the actual HH:MM format (API-19)", () => {
		const spec = buildPublicApiSpec(handlersFromRouteFiles());
		const textVersion = spec.paths["/api/flow/current"]?.get?.responses?.["200"]?.content?.["application/json"]?.schema?.properties?.TextVersion;
		expect(textVersion?.description).toBe('e.g. "Work: 01:23"');
	});

	it("declares a servers entry when built with a non-root baseURL (PLAT-3)", () => {
		const atRoot = buildPublicApiSpec([], { baseURL: "/" });
		expect(atRoot.servers).toBeUndefined();

		const prefixed = buildPublicApiSpec([], { baseURL: "/timehex/" });
		expect(prefixed.servers).toEqual([{ url: "/timehex" }]);
	});

	it("declares the body cap's 413 on every operation that takes a body", () => {
		const spec = buildPublicApiSpec([
			{ route: "/api/c", method: "post", meta: { openAPI: { tags: ["Tags"], summary: "c" } } },
		]);

		expect(spec.paths["/api/c"]?.post?.responses?.["413"]).toEqual({
			$ref: "#/components/responses/BodyTooLarge",
		});
		expect(spec.components.responses?.BodyTooLarge).toBeDefined();
	});
});
