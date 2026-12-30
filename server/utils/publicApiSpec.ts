import type {
	HandlerMetaEntry,
	OpenApiComponents,
	OpenApiDocument,
	OpenApiOperation,
	OpenApiParameter,
	OpenApiTag,
} from "~~/shared/types/openApi";
import { API_VERSION } from "~~/shared/api/changelog";
import { openApiServerUrl } from "~~/shared/utils/appUrl";

/**
 * Builds the public API spec (`GET /openapi.json`, rendered by
 * `app/pages/apidocumentation.vue`) from the route metadata Nitro extracts at
 * build time.
 *
 * A route is public when it is under `/api/`, declares
 * `defineRouteMeta({ openAPI })`, and is not under one of the internal
 * prefixes below. Everything else — including routes Nuxt and its modules add —
 * stays out, which is why this exists instead of Nitro's own
 * `/_openapi.json`: that one lists every handler.
 *
 * `test/openapi/routeMeta.test.ts` reads the route files the way Nitro does and
 * fails when a public route has no metadata, when an internal one has some, or
 * when a `$ref` points nowhere.
 */

/**
 * Routes that are never documented, metadata or not. The `auth`, `email`,
 * `test`, `utilities` and `user` domains are session/account plumbing (see
 * CLAUDE.md); the billing webhook is called by the payment provider, and the
 * checkout and portal by the website's own pages, not by API-key clients. The health probe is operational plumbing for Docker and
 * monitors, not part of the authenticated application API; README documents it.
 */
export const INTERNAL_ROUTE_PREFIXES = [
	"/api/_",
	"/api/auth/",
	"/api/email/",
	"/api/test/",
	"/api/utilities/",
	"/api/user/",
	"/api/billing/checkout",
	"/api/billing/config",
	"/api/billing/portal",
	"/api/billing/webhook",
	"/api/health",
] as const;

/**
 * The internal routes TimeHex's own clients call (the mobile apps and the
 * browser extension). They stay out of the public documentation, but an
 * installed app breaks when one changes, so they are held to the same API
 * version as the public routes: each declares `defineRouteMeta({ openAPI })`,
 * and its shape is part of the recorded contract
 * (`test/openapi/apiContract.json`). `test/openapi/apiContract.test.ts` fails
 * when a client's source names an internal route that is missing here.
 */
export const CLIENT_ROUTES: ReadonlySet<string> = new Set([
	"POST /api/auth/apple",
	"POST /api/auth/clienttoken",
	"GET /api/auth/methods",
	"GET /api/auth/providers",
	"GET /api/auth/signup",
	"POST /api/auth/signup",
	"POST /api/auth/token",
	"GET /api/email/completeVerification",
	"POST /api/email/startAccountDeletion",
	"POST /api/email/startVerification",
	"GET /api/health",
	"GET /api/user/apikeys",
	"GET /api/user/day-bounds",
	"POST /api/user/deleteAccount",
	"POST /api/user/deleteApiKey",
	"GET /api/user/settings",
	"POST /api/user/settings",
	"GET /api/user/timezone",
	"POST /api/user/timezone",
	"GET /api/utilities/timezones",
]);

/**
 * The sections of the documentation, in page order, with the paragraph shown
 * under each heading. A route whose tag is not listed here still appears, in a
 * section of its own after these.
 */
export const PUBLIC_API_TAGS: OpenApiTag[] = [
	{
		name: "Buckets",
		description:
			"Categories for time entries. Each has a short code, a display name, and a color.",
	},
	{
		name: "Entries",
		description:
			"Completed time blocks with a start and end Unix timestamp (seconds).",
	},
	{
		name: "Flow",
		description:
			"The currently running timer session. Only one flow can be active at a time.",
	},
	{
		name: "Tags",
		description:
			"Tags can be applied to entries and flows. Pass tag IDs via the `newTags` field on entry/flow endpoints.",
	},
	{
		name: "Goals",
		description:
			"Time targets associated with one or more buckets. A goal carries a list of bucket IDs and a list of ranges (per-day-type minimum/maximum durations).",
	},
	{
		name: "Goal Overrides",
		description:
			"One-off replacements for a goal's minimum/maximum on a single day. When an override exists for a goal and date, it takes the place of the goal's range in every completion-percentage calculation for that day. At most one override may exist per goal per day.",
	},
	{
		name: "Browser Triggers",
		description:
			"Rules the TimeHex browser extension runs as you browse: when a matching page opens, comes into focus, or is left, and the conditions hold (the running timer, today's goals, the time of day), start or stop a timer, tag it, or redirect the tab. These endpoints hold the triggers an account syncs between browsers; the extension can also keep triggers that never leave one browser. The rule is `Definition`, validated on every write, and its full shape is in `shared/triggers/definition.ts`.",
	},
	{
		name: "Query",
		description: "Search completed entries with combined filters.",
	},
	{
		name: "Day Records",
		description:
			"Daily summaries with cached goal percentages.\n\nThese reporting endpoints predate the PascalCase migration and intentionally return snake_case / camelCase shapes.",
	},
	{
		name: "Composite",
		description:
			"Combined reads that bundle several data shapes for a day.\n\nThese reporting endpoints predate the PascalCase migration and intentionally return snake_case / camelCase shapes.",
	},
	{
		name: "Watch",
		description: "Compact reads suited to watch / glanceable surfaces.",
	},
	{
		name: "Dashboard",
		description:
			"The widget layout of the web dashboard. The widget types and their configuration follow the web app and may change with it.",
	},
	{
		name: "Export",
		description:
			"Every entry, bucket, tag, goal and setting the account owns, over its whole history, as JSON or as CSV files. Available to read-only keys, and whatever the account's subscription state. Both formats share a limit of 20 exports per account per hour.",
	},
	{
		name: "Billing",
		description:
			"The hosted plan's subscription state. On an instance without billing configured, every account reads as never subscribed.",
	},
	{
		name: "Server",
		description:
			"What the server itself supports, for a client to check before it signs in.",
	},
];

/** Shapes and responses every domain uses, so no single route has to own them. */
const COMMON_COMPONENTS: OpenApiComponents = {
	securitySchemes: {
		apiKey: {
			type: "apiKey",
			in: "header",
			name: "Authorization",
			description:
				"An API key from the Settings page, sent as the whole header value (no scheme prefix).",
		},
	},
	schemas: {
		ActionResult: {
			type: "object",
			description:
				"What a POST endpoint returns when it has no data to hand back.",
			properties: {
				Success: {
					type: "boolean",
					description: "Whether the action happened",
				},
				Message: { type: "string", description: "Developer-facing feedback" },
				// Routes whose ResponseObject carries data declare their own result shape.
				ResponseObject: { type: "null" },
			},
		},
		IdBody: {
			type: "object",
			required: ["id"],
			properties: { id: { type: "integer", minimum: 1, maximum: 2147483647 } },
		},
	},
	parameters: {
		StartDate: {
			name: "startDate",
			in: "query",
			required: true,
			description: "ISO date yyyy-MM-dd",
			schema: { type: "string", format: "date" },
		},
		EndDate: {
			name: "endDate",
			in: "query",
			required: true,
			description: "ISO date yyyy-MM-dd",
			schema: { type: "string", format: "date" },
		},
	},
	responses: {
		Unauthorized: { description: "The API key is missing or invalid." },
		Forbidden: {
			description:
				"A read-only key on a POST (`data.code` is `read_only_key`), or a suspended account (`data.code` is `account_suspended`).",
		},
		BodyTooLarge: {
			description:
				"The request body is over 1 MiB (`data.code` is `body_too_large`, `data.maxBytes` the cap). Not an ActionResult: nothing was attempted. A body that declares its length is refused before the endpoint runs; a chunked body is measured as the endpoint reads it, so an endpoint that takes no body ignores one.",
		},
	},
};

export function isPublicApiRoute(route: string): boolean {
	return (
		route.startsWith("/api/") &&
		!INTERNAL_ROUTE_PREFIXES.some((prefix) => route.startsWith(prefix))
	);
}

/** Whether one of TimeHex's own clients calls this internal route (`CLIENT_ROUTES`). */
export function isClientRoute(route: string, method: string | undefined): boolean {
	return CLIENT_ROUTES.has(`${(method ?? "get").toUpperCase()} ${route}`);
}

/** Nitro's `/api/bucket/:id` → OpenAPI's `/api/bucket/{id}`, plus the path parameters it implies. */
function normalizeRoute(route: string): {
	path: string;
	pathParameters: OpenApiParameter[];
} {
	const path = route.replace(/:(\w+)/g, "{$1}");
	const pathParameters = [...path.matchAll(/\{(\w+)\}/g)].map(
		(match): OpenApiParameter => ({
			name: match[1],
			in: "path",
			required: true,
			schema: { type: "string" },
		}),
	);
	return { path, pathParameters };
}

/** Adds each named entry of `from` that `into` does not have yet; the first route to define a name keeps it. */
function mergeComponents(
	into: OpenApiComponents,
	from: OpenApiComponents | undefined,
): void {
	if (from == null) return;
	for (const section of Object.keys(from) as (keyof OpenApiComponents)[]) {
		const entries = from[section];
		if (entries == null) continue;
		const target = (into[section] ??= {}) as Record<string, unknown>;
		for (const [name, value] of Object.entries(entries)) {
			if (!(name in target)) target[name] = value;
		}
	}
}

const METHOD_ORDER = ["get", "post", "put", "patch", "delete"];

/** The methods whose body the body cap measures (`server/middleware/00.bodyLimit.ts`). */
const PAYLOAD_METHODS = new Set(["post", "put", "patch", "delete"]);

function compareOperations(
	a: { path: string; method: string },
	b: { path: string; method: string },
): number {
	const byMethod =
		METHOD_ORDER.indexOf(a.method) - METHOD_ORDER.indexOf(b.method);
	if (byMethod !== 0) return byMethod;
	return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

export function buildPublicApiSpec(
	handlers: readonly HandlerMetaEntry[],
	options?: {
		baseURL?: string;
		/** Adds `CLIENT_ROUTES`, for the recorded contract. Never for a document the server hands out. */
		includeClientRoutes?: boolean;
	},
): OpenApiDocument {
	const components: OpenApiComponents = structuredClone(COMMON_COMPONENTS);
	const operations: {
		path: string;
		method: string;
		operation: OpenApiOperation;
	}[] = [];

	for (const handler of handlers) {
		const meta = handler.meta?.openAPI;
		if (
			meta == null ||
			handler.route == null ||
			!(
				isPublicApiRoute(handler.route) ||
				(options?.includeClientRoutes === true &&
					isClientRoute(handler.route, handler.method))
			)
		)
			continue;

		const { $global, ...declared } = structuredClone(meta);
		mergeComponents(components, $global?.components);

		const { path, pathParameters } = normalizeRoute(handler.route);
		const declaredParameters = declared.parameters ?? [];
		const declaredNames = new Set(
			declaredParameters.map((parameter) => parameter.name),
		);
		// A route-declared parameter replaces the inferred one of the same name.
		const parameters = [
			...pathParameters.filter(
				(parameter) => !declaredNames.has(parameter.name),
			),
			...declaredParameters,
		];

		operations.push({
			path,
			method: (handler.method ?? "get").toLowerCase(),
			operation: {
				...declared,
				tags: declared.tags?.length ? declared.tags : ["Other"],
				...(parameters.length > 0 ? { parameters } : {}),
				responses: {
					200: { description: "OK" },
					...declared.responses,
					// `security: []` is OpenAPI for "needs no authentication".
					...(declared.security?.length === 0
						? {}
						: {
								401: { $ref: "#/components/responses/Unauthorized" },
								403: { $ref: "#/components/responses/Forbidden" },
							}),
					// The body cap (`server/middleware/00.bodyLimit.ts`) answers
					// before any route that takes a body.
					...(PAYLOAD_METHODS.has((handler.method ?? "get").toLowerCase())
						? { 413: { $ref: "#/components/responses/BodyTooLarge" } }
						: {}),
				},
			},
		});
	}

	operations.sort(compareOperations);
	const paths: OpenApiDocument["paths"] = {};
	for (const { path, method, operation } of operations) {
		(paths[path] ??= {})[method] = operation;
	}

	// Listed sections first, in page order, then any tag a route introduced.
	const used = new Set(
		operations.flatMap(({ operation }) => operation.tags ?? []),
	);
	const tags = PUBLIC_API_TAGS.filter((tag) => used.has(tag.name));
	for (const name of used) {
		if (!tags.some((tag) => tag.name === name)) tags.push({ name });
	}

	const serverUrl = openApiServerUrl(options?.baseURL);

	return {
		openapi: "3.1.0",
		info: {
			title: "TimeHex API",
			version: String(API_VERSION),
			description:
				"The TimeHex public API. Authenticate with an API key in the Authorization header. Response objects use PascalCase field names, except the reporting endpoints that say otherwise; POST request bodies use camelCase.",
		},
		...(serverUrl != null ? { servers: [{ url: serverUrl }] } : {}),
		security: [{ apiKey: [] }],
		tags,
		paths,
		components,
	};
}
