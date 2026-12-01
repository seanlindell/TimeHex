import { describe, expect, it } from "vitest";
import {
	describe as describeText,
	docSections,
	parametersToShape,
	schemaToShape,
	slugify,
} from "~/utils/openApiDisplay";
import { buildPublicApiSpec } from "~~/server/utils/publicApiSpec";
import type { OpenApiDocument } from "~~/shared/types/openApi";
import { handlersFromRouteFiles } from "./extractRouteMeta";

const spec: OpenApiDocument = {
	openapi: "3.1.0",
	info: { title: "t", version: "1" },
	tags: [],
	paths: {},
	components: {
		schemas: {
			Tag: {
				type: "object",
				properties: {
					Id: { type: "integer" },
					Name: { type: "string", description: "Display name" },
				},
			},
			Kind: { type: "string", enum: ["a", "b"] },
		},
		parameters: {
			Day: {
				name: "day",
				in: "query",
				required: true,
				schema: { type: "string" },
			},
		},
	},
};

describe("schemaToShape", () => {
	it("writes a response object with every field present and comments aligned", () => {
		expect(schemaToShape(spec, { $ref: "#/components/schemas/Tag" })).toBe(
			[
				"{",
				"  Id: number",
				`${"  Name: string".padEnd(28)}// Display name`,
				"}",
			].join("\n"),
		);
	});

	it("marks optional fields of what a client sends", () => {
		const shape = schemaToShape(
			spec,
			{
				type: "object",
				required: ["id"],
				properties: { id: { type: "integer" }, note: { type: "string" } },
			},
			true,
		);
		expect(shape).toBe(
			["{", "  id: number", "  note?: string", "}"].join("\n"),
		);
	});

	it("handles nullable types, enums, unions and arrays", () => {
		expect(schemaToShape(spec, { type: ["string", "null"] })).toBe(
			"string | null",
		);
		expect(schemaToShape(spec, { $ref: "#/components/schemas/Kind" })).toBe(
			'"a" | "b"',
		);
		expect(
			schemaToShape(spec, {
				type: ["string", "null"],
				oneOf: [{ type: "string", enum: ["x"] }, { type: "null" }],
			}),
		).toBe('"x" | null');
		expect(
			schemaToShape(spec, {
				type: "array",
				items: { type: ["integer", "null"] },
			}),
		).toBe("(number | null)[]");
		expect(
			schemaToShape(spec, {
				type: "array",
				items: { type: "array", items: { type: ["integer", "null"] } },
			}),
		).toBe("(number | null)[][]");
		expect(
			schemaToShape(spec, {
				type: ["object", "null"],
				oneOf: [{ $ref: "#/components/schemas/Kind" }, { type: "null" }],
			}),
		).toBe('"a" | "b" | null');
		expect(
			schemaToShape(spec, {
				type: "array",
				items: { $ref: "#/components/schemas/Tag" },
			}),
		).toMatch(/^\{\n[\s\S]*\n\}\[\]$/);
		expect(
			schemaToShape(
				spec,
				{
					type: "array",
					items: {
						type: "object",
						oneOf: [
							{
								type: "object",
								required: ["kind"],
								properties: {
									kind: { type: "string", enum: ["a"] },
									value: { type: "integer" },
								},
							},
							{
								type: "object",
								required: ["kind"],
								properties: {
									kind: { type: "string", enum: ["b"] },
									label: { type: "string" },
								},
							},
						],
					},
				},
				true,
			),
		).toBe(
			[
				"({",
				'  kind: "a"',
				"  value?: number",
				"} | {",
				'  kind: "b"',
				"  label?: string",
				"})[]",
			].join("\n"),
		);
	});

	it("puts a multi-line field's comment on its closing line", () => {
		const shape = schemaToShape(spec, {
			type: "object",
			properties: {
				Tags: {
					type: "array",
					items: { $ref: "#/components/schemas/Tag" },
					description: "Attached",
				},
			},
		});
		expect(shape.split("\n").at(-2)).toBe(`${"  }[]".padEnd(28)}// Attached`);
	});

	it("does not loop on a schema that refers to itself", () => {
		const looped: OpenApiDocument = {
			...spec,
			components: {
				schemas: {
					Node: {
						type: "object",
						properties: { Next: { $ref: "#/components/schemas/Node" } },
					},
				},
			},
		};
		expect(
			schemaToShape(looped, { $ref: "#/components/schemas/Node" }),
		).toContain("Next: Node");
	});
});

describe("parametersToShape", () => {
	it("resolves parameter refs and keeps one location", () => {
		const shape = parametersToShape(
			spec,
			[
				{ $ref: "#/components/parameters/Day" },
				{ name: "id", in: "path", required: true, schema: { type: "integer" } },
			],
			"query",
		);
		expect(shape).toBe(["{", "  day: string", "}"].join("\n"));
		expect(parametersToShape(spec, [], "path")).toBeNull();
	});
});

describe("describe", () => {
	it("splits paragraphs and code runs", () => {
		expect(describeText("Use `id` here.\n\nThen `x`")).toEqual([
			[
				{ code: false, text: "Use " },
				{ code: true, text: "id" },
				{ code: false, text: " here." },
			],
			[
				{ code: false, text: "Then " },
				{ code: true, text: "x" },
			],
		]);
		expect(describeText(undefined)).toEqual([]);
	});
});

describe("docSections", () => {
	it("renders every documented route, in the listed section order", () => {
		const real = buildPublicApiSpec(handlersFromRouteFiles());
		const sections = docSections(real);
		expect(sections[0]?.name).toBe("Buckets");
		expect(sections.map((section) => section.id)).toContain("goal-overrides");
		const endpoints = sections.flatMap((section) => section.endpoints);
		expect(endpoints).toHaveLength(
			Object.values(real.paths).flatMap((methods) => Object.keys(methods))
				.length,
		);

		const create = endpoints.find(
			(entry) => entry.path === "/api/entry/create",
		)!;
		expect(create.editKeyRequired).toBe(true);
		expect(create.requestBody).toContain("  timeBucketId: number");
		expect(create.requestBody).toContain("  newTags?: number[]");
		expect(create.response).toContain("ResponseObject: number | null");

		const one = endpoints.find((entry) => entry.path === "/api/bucket/{id}")!;
		expect(one.editKeyRequired).toBe(false);
		expect(one.pathParameters).toContain("id: number");

		const dashboardSave = endpoints.find(
			(entry) => entry.path === "/api/dashboard/widgets" && entry.method === "POST",
		)!;
		expect(dashboardSave.requestBody).toContain("  widgets: ({");
		expect(dashboardSave.requestBody).toContain("  })[]");
	});

	it("slugs anchors", () => {
		expect(slugify("GET /api/bucket/{id}")).toBe("get-api-bucket-id");
	});
});
