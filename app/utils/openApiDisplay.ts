import type {
	OpenApiDocument,
	OpenApiOperation,
	OpenApiParameter,
	OpenApiSchema,
	OpenApiTag,
} from "~~/shared/types/openApi";

/**
 * Turns the public OpenAPI spec into what `app/pages/apidocumentation.vue`
 * shows: sections per tag, one card per operation, and each schema written as
 * the TypeScript-like shape the hand-written page used to carry.
 */

export type DocSegment = { code: boolean; text: string };

export type DocEndpoint = {
	anchor: string;
	method: string;
	path: string;
	summary: string;
	/** Paragraphs, each split into plain text and `code` runs. */
	description: DocSegment[][];
	editKeyRequired: boolean;
	pathParameters: string | null;
	queryParameters: string | null;
	requestBody: string | null;
	response: string | null;
};

export type DocSection = {
	id: string;
	name: string;
	description: DocSegment[][];
	endpoints: DocEndpoint[];
};

const COMMENT_COLUMN = 28;
const MAX_DEPTH = 8;

export function slugify(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

/** Splits prose on blank lines into paragraphs, and each paragraph on backticks into text and code. */
export function describe(text: string | undefined): DocSegment[][] {
	if (text == null || text.trim() === "") return [];
	return text
		.split(/\n\s*\n/)
		.map((paragraph) => paragraph.trim())
		.filter((paragraph) => paragraph !== "")
		.map((paragraph) =>
			paragraph
				.split("`")
				.map((part, index) => ({ code: index % 2 === 1, text: part }))
				.filter((segment) => segment.text !== ""),
		);
}

function resolveRef<T>(
	spec: OpenApiDocument,
	ref: string,
): { name: string; value: T | undefined } {
	const [, , section, name] = ref.split("/");
	const components = spec.components as Record<
		string,
		Record<string, unknown> | undefined
	>;
	return {
		name: name ?? ref,
		value: components[section ?? ""]?.[name ?? ""] as T | undefined,
	};
}

function withComment(line: string, comment: string | undefined): string {
	if (comment == null || comment === "") return line;
	const flat = comment.replace(/\s+/g, " ").trim();
	return `${line.padEnd(Math.max(COMMENT_COLUMN, line.length + 1))}// ${flat}`;
}

function typeName(type: string): string {
	return type === "integer" ? "number" : type;
}

function isUnionSchema(
	spec: OpenApiDocument,
	schema: OpenApiSchema | undefined,
	seen: string[],
): boolean {
	if (schema == null || seen.length > MAX_DEPTH) return false;
	if (schema.$ref != null) {
		const { name, value } = resolveRef<OpenApiSchema>(spec, schema.$ref);
		if (value == null || seen.includes(name)) return false;
		return isUnionSchema(spec, value, [...seen, name]);
	}
	const union = schema.oneOf ?? schema.anyOf;
	if (union != null) {
		return union.length > 1 || (union.length === 1 && isUnionSchema(spec, union[0], seen));
	}
	if (schema.enum != null) return schema.enum.length > 1;
	return Array.isArray(schema.type) && schema.type.length > 1;
}

/** One schema as a type expression; objects span several lines indented by `indent`. */
function typeText(
	spec: OpenApiDocument,
	schema: OpenApiSchema | undefined,
	indent: string,
	seen: string[],
	input: boolean,
): string {
	if (schema == null) return "unknown";
	if (seen.length > MAX_DEPTH) return "…";

	if (schema.$ref != null) {
		const { name, value } = resolveRef<OpenApiSchema>(spec, schema.$ref);
		if (value == null || seen.includes(name)) return name;
		return typeText(spec, value, indent, [...seen, name], input);
	}

	const union = schema.oneOf ?? schema.anyOf;
	if (union != null) {
		return union
			.map((member) => typeText(spec, member, indent, seen, input))
			.join(" | ");
	}

	if (schema.const !== undefined) return JSON.stringify(schema.const);

	const types =
		schema.type == null
			? []
			: Array.isArray(schema.type)
				? schema.type
				: [schema.type];

	if (schema.enum != null) {
		// Shown as declared: an enum without null does not accept null, whatever
		// `type` says (routeMeta.test.ts refuses that combination).
		return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
	}

	if (types.length === 0) {
		return schema.properties != null
			? objectText(spec, schema, indent, seen, input)
			: "unknown";
	}

	return types
		.map((type) => {
			if (type === "object") {
				return schema.properties != null
					? objectText(spec, schema, indent, seen, input)
					: "object";
			}
			if (type === "array") {
				const item = typeText(spec, schema.items, indent, seen, input);
				// Any union item (single-line or multi-line) needs brackets before `[]` so `[]` binds to the whole union.
				return isUnionSchema(spec, schema.items, seen)
					? `(${item})[]`
					: `${item}[]`;
			}
			return typeName(type);
		})
		.join(" | ");
}

function objectText(
	spec: OpenApiDocument,
	schema: OpenApiSchema,
	indent: string,
	seen: string[],
	input: boolean,
): string {
	const inner = `${indent}  `;
	const required = new Set(schema.required ?? []);
	const lines = Object.entries(schema.properties ?? {}).map(
		([key, property]) => {
			// What a client sends marks its optional fields; what the server answers always carries every field.
			const optional = input && !required.has(key) ? "?" : "";
			const text = typeText(spec, property, inner, seen, input);
			const description = property.description;
			const lastBreak = text.lastIndexOf("\n");
			if (lastBreak === -1)
				return withComment(`${inner}${key}${optional}: ${text}`, description);
			// A multi-line type carries its comment on its closing line.
			return `${inner}${key}${optional}: ${text.slice(0, lastBreak)}\n${withComment(text.slice(lastBreak + 1), description)}`;
		},
	);
	return `{\n${lines.join("\n")}\n${indent}}`;
}

/** A schema written as a shape: `{ Id: number … }`, `{ … }[]`, `number | null`. */
export function schemaToShape(
	spec: OpenApiDocument,
	schema: OpenApiSchema | undefined,
	input = false,
): string {
	return typeText(spec, schema, "", [], input);
}

function resolveParameter(
	spec: OpenApiDocument,
	parameter: OpenApiParameter,
): OpenApiParameter {
	if (parameter.$ref == null) return parameter;
	return resolveRef<OpenApiParameter>(spec, parameter.$ref).value ?? parameter;
}

/** Parameters of one location as an object shape; `?` marks the optional ones. */
export function parametersToShape(
	spec: OpenApiDocument,
	parameters: OpenApiParameter[] | undefined,
	location: "path" | "query",
): string | null {
	const matching = (parameters ?? [])
		.map((parameter) => resolveParameter(spec, parameter))
		.filter((parameter) => parameter.in === location);
	if (matching.length === 0) return null;
	const properties: Record<string, OpenApiSchema> = {};
	const required: string[] = [];
	for (const parameter of matching) {
		if (parameter.name == null) continue;
		properties[parameter.name] = {
			...parameter.schema,
			description: parameter.description,
		};
		if (parameter.required) required.push(parameter.name);
	}
	return schemaToShape(spec, { type: "object", properties, required }, true);
}

function jsonSchema(
	content: Record<string, { schema?: OpenApiSchema }> | undefined,
): OpenApiSchema | undefined {
	return content?.["application/json"]?.schema;
}

function endpoint(
	spec: OpenApiDocument,
	path: string,
	method: string,
	operation: OpenApiOperation,
): DocEndpoint {
	const requestSchema = jsonSchema(operation.requestBody?.content);
	const responseSchema = jsonSchema(operation.responses?.["200"]?.content);
	return {
		anchor: slugify(`${method} ${path}`),
		method: method.toUpperCase(),
		path,
		summary: operation.summary ?? "",
		description: describe(operation.description),
		// authorizeRequest refuses a read-only key on every mutating method.
		editKeyRequired: method !== "get",
		pathParameters: parametersToShape(spec, operation.parameters, "path"),
		queryParameters: parametersToShape(spec, operation.parameters, "query"),
		requestBody:
			requestSchema == null ? null : schemaToShape(spec, requestSchema, true),
		response:
			responseSchema == null ? null : schemaToShape(spec, responseSchema),
	};
}

/** The spec's operations grouped into sections, in the order of the spec's `tags`. */
export function docSections(spec: OpenApiDocument): DocSection[] {
	const sections = new Map<string, DocSection>();
	const section = (tag: OpenApiTag): DocSection => ({
		id: slugify(tag.name),
		name: tag.name,
		description: describe(tag.description),
		endpoints: [],
	});
	for (const tag of spec.tags) sections.set(tag.name, section(tag));

	for (const [path, operations] of Object.entries(spec.paths)) {
		for (const [method, operation] of Object.entries(operations)) {
			const name = operation.tags?.[0] ?? "Other";
			if (!sections.has(name)) sections.set(name, section({ name }));
			sections
				.get(name)!
				.endpoints.push(endpoint(spec, path, method, operation));
		}
	}
	return [...sections.values()].filter((entry) => entry.endpoints.length > 0);
}
