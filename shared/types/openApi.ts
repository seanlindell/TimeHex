/**
 * The part of OpenAPI 3.1 that the public API spec uses: what the routes
 * declare with `defineRouteMeta({ openAPI })`, what `server/utils/publicApiSpec.ts`
 * assembles from them, and what the documentation page renders. Anything the
 * routes add beyond these fields passes through untouched.
 */

/** A JSON Schema (OpenAPI 3.1 dialect), or a `$ref` to one under `components.schemas`. */
export type OpenApiSchema = {
	$ref?: string;
	type?: string | string[];
	description?: string;
	properties?: Record<string, OpenApiSchema>;
	required?: string[];
	items?: OpenApiSchema;
	enum?: (string | number | boolean | null)[];
	const?: string | number | boolean | null;
	oneOf?: OpenApiSchema[];
	anyOf?: OpenApiSchema[];
	additionalProperties?: boolean | OpenApiSchema;
	format?: string;
	minimum?: number;
	maximum?: number;
	[key: string]: unknown;
};

export type OpenApiParameter = {
	$ref?: string;
	name?: string;
	in?: "query" | "path" | "header" | "cookie";
	required?: boolean;
	description?: string;
	schema?: OpenApiSchema;
	[key: string]: unknown;
};

export type OpenApiMediaType = { schema?: OpenApiSchema; example?: unknown };

export type OpenApiRequestBody = {
	description?: string;
	required?: boolean;
	content?: Record<string, OpenApiMediaType>;
};

export type OpenApiResponse = {
	$ref?: string;
	description?: string;
	content?: Record<string, OpenApiMediaType>;
};

export type OpenApiOperation = {
	tags?: string[];
	summary?: string;
	description?: string;
	parameters?: OpenApiParameter[];
	requestBody?: OpenApiRequestBody;
	responses?: Record<string, OpenApiResponse>;
	/** Overrides the document's; an empty list means no authentication. */
	security?: Record<string, string[]>[];
	[key: string]: unknown;
};

export type OpenApiTag = { name: string; description?: string };

export type OpenApiComponents = {
	schemas?: Record<string, OpenApiSchema>;
	parameters?: Record<string, OpenApiParameter>;
	responses?: Record<string, OpenApiResponse>;
	securitySchemes?: Record<string, Record<string, unknown>>;
};

export type OpenApiServer = { url: string; description?: string };

export type OpenApiDocument = {
	openapi: string;
	info: { title: string; version: string; description?: string };
	servers?: OpenApiServer[];
	security?: Record<string, string[]>[];
	tags: OpenApiTag[];
	paths: Record<string, Record<string, OpenApiOperation>>;
	components: OpenApiComponents;
};

/** What a route file declares with `defineRouteMeta`. `$global` is merged into the document's components. */
export type RouteOpenApiMeta = OpenApiOperation & {
	$global?: { components?: OpenApiComponents };
};

/** One entry of Nitro's build-time handler list, as `#nitro-internal-virtual/server-handlers-meta` exports it. */
export type HandlerMetaEntry = {
	route?: string;
	method?: string;
	meta?: { openAPI?: RouteOpenApiMeta } | null;
};
