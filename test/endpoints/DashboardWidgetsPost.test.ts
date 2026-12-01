import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildPublicApiSpec } from "~~/server/utils/publicApiSpec";
import { handlersFromRouteFiles } from "../openapi/extractRouteMeta";
import isIsoDate from "~~/shared/utils/isIsoDate";
import { WIDGET_TYPES } from "~~/shared/widgets/catalog";

const authorizeRequest = vi.fn();
const readBody = vi.fn();

vi.mock("~/utils/authorizeRequest", () => ({
	default: authorizeRequest,
}));
vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("defineRouteMeta", () => undefined);
vi.stubGlobal("readBody", readBody);

type Handler = (event: unknown) => Promise<{ Success: boolean; Message: string; ResponseObject: unknown }>;
const dashboardWidgetsPostHandler = (await import("~~/server/api/dashboard/widgets.post")).default as unknown as Handler;

type JsonSchema = {
	$ref?: string;
	type?: string | string[];
	enum?: unknown[];
	required?: string[];
	properties?: Record<string, JsonSchema>;
	items?: JsonSchema;
	oneOf?: JsonSchema[];
	minimum?: number;
	maximum?: number;
	format?: string;
};

function matchesSchema(
	value: unknown,
	schema: JsonSchema,
	schemas: Record<string, JsonSchema>,
): boolean {
	if (schema.$ref) {
		const name = schema.$ref.replace("#/components/schemas/", "");
		const target = schemas[name];
		if (!target) throw new Error(`Unresolved $ref: ${schema.$ref}`);
		return matchesSchema(value, target, schemas);
	}

	if (schema.type !== undefined) {
		const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
		const ok = allowed.some((type) => {
			if (type === "null") return value === null;
			if (type === "array") return Array.isArray(value);
			if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
			if (type === "integer") return typeof value === "number" && Number.isInteger(value);
			if (type === "number") return typeof value === "number" && Number.isFinite(value);
			if (type === "string") return typeof value === "string";
			if (type === "boolean") return typeof value === "boolean";
			return false;
		});
		if (!ok) return false;
	}

	if (schema.enum && !schema.enum.includes(value)) return false;
	if (schema.format === "date" && !isIsoDate(value)) return false;
	if (typeof value === "number") {
		if (schema.minimum !== undefined && value < schema.minimum) return false;
		if (schema.maximum !== undefined && value > schema.maximum) return false;
	}

	if (Array.isArray(value) && schema.items) {
		if (!value.every((item) => matchesSchema(item, schema.items!, schemas))) return false;
	}

	if (value !== null && typeof value === "object" && !Array.isArray(value)) {
		const record = value as Record<string, unknown>;
		if (schema.required?.some((key) => !Object.hasOwn(record, key))) return false;
		if (schema.properties) {
			for (const [key, propSchema] of Object.entries(schema.properties)) {
				if (Object.hasOwn(record, key) && !matchesSchema(record[key], propSchema, schemas)) {
					return false;
				}
			}
		}
	}

	if (schema.oneOf) {
		const matchCount = schema.oneOf.filter((branch) => matchesSchema(value, branch, schemas)).length;
		if (matchCount !== 1) return false;
	}

	return true;
}

describe("POST /api/dashboard/widgets", () => {
	const dashboardWidgetService = {
		saveDashboardWidgets: vi.fn(),
	};

	const makeEvent = () => ({
		method: "POST",
		headers: new Headers(),
		context: {
			container: {
				resolve: (name: string) => {
					if (name === "dashboardWidgetService") return dashboardWidgetService;
					throw new Error(`Unexpected resolve(${name})`);
				},
			},
		},
	});

	beforeEach(() => {
		vi.clearAllMocks();
		authorizeRequest.mockResolvedValue({ id: 7, name: "tester", email: "tester@example.com" });
		dashboardWidgetService.saveDashboardWidgets.mockResolvedValue({
			Success: true,
			Message: "Dashboard saved",
		});
	});

	it.each([
		["empty object", {}],
		["missing body (undefined)", undefined],
		["null body", null],
		["top-level array body", []],
		["string widgets", { widgets: "bad" }],
		["null widgets", { widgets: null }],
		["object widgets", { widgets: { widgetType: "current-flow" } }],
	])("API-2: refuses %s instead of wiping the dashboard", async (_label, body) => {
		readBody.mockResolvedValue(body);

		const result = await dashboardWidgetsPostHandler(makeEvent());

		expect(result.Success).toBe(false);
		expect(dashboardWidgetService.saveDashboardWidgets).not.toHaveBeenCalled();
	});

	it("forwards an explicit empty array so clearing the dashboard still works", async () => {
		readBody.mockResolvedValue({ widgets: [] });

		const result = await dashboardWidgetsPostHandler(makeEvent());

		expect(result.Success).toBe(true);
		expect(dashboardWidgetService.saveDashboardWidgets).toHaveBeenCalledWith(7, []);
	});

	describe("emitted OpenAPI requestBody schema", () => {
		const spec = buildPublicApiSpec(handlersFromRouteFiles());
		const postOp = spec.paths["/api/dashboard/widgets"]?.post as {
			requestBody?: { content?: { "application/json"?: { schema?: JsonSchema } } };
		};
		const requestSchema = postOp?.requestBody?.content?.["application/json"]?.schema as JsonSchema;
		const schemas = (spec.components?.schemas ?? {}) as Record<string, JsonSchema>;

		it("accepts every widget type and every config shape the server accepts", () => {
			expect(requestSchema).toBeDefined();

			const acceptedPayloads: unknown[] = [
				{ widgets: [] },
				// Every catalog widget with omitted or null config
				...WIDGET_TYPES.flatMap((widgetType) => [
					{ widgets: [{ widgetType }] },
					{ widgets: [{ widgetType, config: null }] },
				]),
				// bucket-totals
				{ widgets: [{ widgetType: "bucket-totals", config: { monthsAgo: 0 } }] },
				{ widgets: [{ widgetType: "bucket-totals", config: { monthsAgo: 1200 } }] },
				// hourly-heatmap (explicit range, preset + fixed YYYY-MM-DD, legacy/null dateRange)
				{
					widgets: [
						{
							widgetType: "hourly-heatmap",
							config: {
								dateRange: {
									start: { kind: "preset", preset: "start-of-month" },
									end: { kind: "fixed", date: "2026-06-23" },
								},
							},
						},
					],
				},
				{ widgets: [{ widgetType: "hourly-heatmap", config: {} }] },
				{ widgets: [{ widgetType: "hourly-heatmap", config: { monthsAgo: 2 } }] },
				{ widgets: [{ widgetType: "hourly-heatmap", config: { dateRange: null } }] },
				// goal-completion-today
				{ widgets: [{ widgetType: "goal-completion-today", config: { xAxisSpan: "full-day" } }] },
				{ widgets: [{ widgetType: "goal-completion-today", config: { xAxisSpan: "day-so-far" } }] },
				// config-less widget with an arbitrary object config (ignored by server)
				{ widgets: [{ widgetType: "time-activity-today", config: { anything: true } }] },
			];

			for (const payload of acceptedPayloads) {
				expect(matchesSchema(payload, requestSchema, schemas), JSON.stringify(payload)).toBe(true);
			}
		});

		it("rejects payloads and malformed configs the server refuses", () => {
			const rejectedPayloads: unknown[] = [
				{},
				{ widgets: "bad" },
				{ widgets: [null] },
				{ widgets: [{ widgetType: "toString" }] },
				{ widgets: [{ widgetType: "bucket-totals", config: {} }] },
				{ widgets: [{ widgetType: "bucket-totals", config: { monthsAgo: -1 } }] },
				{ widgets: [{ widgetType: "bucket-totals", config: { monthsAgo: 1201 } }] },
				{ widgets: [{ widgetType: "bucket-totals", config: { monthsAgo: 1.5 } }] },
				{ widgets: [{ widgetType: "bucket-totals", config: [] }] },
				{ widgets: [{ widgetType: "hourly-heatmap", config: [] }] },
				{ widgets: [{ widgetType: "hourly-heatmap", config: { dateRange: {} } }] },
				{
					widgets: [
						{
							widgetType: "hourly-heatmap",
							config: {
								dateRange: {
									start: { kind: "fixed", date: "2026-W01-1" },
									end: { kind: "preset", preset: "today" },
								},
							},
						},
					],
				},
				{
					widgets: [
						{
							widgetType: "hourly-heatmap",
							config: {
								dateRange: {
									start: { kind: "preset", preset: "not-a-preset" },
									end: { kind: "preset", preset: "today" },
								},
							},
						},
					],
				},
				{ widgets: [{ widgetType: "goal-completion-today", config: {} }] },
				{ widgets: [{ widgetType: "goal-completion-today", config: { xAxisSpan: "forever" } }] },
			];

			for (const payload of rejectedPayloads) {
				expect(matchesSchema(payload, requestSchema, schemas), JSON.stringify(payload)).toBe(false);
			}
		});
	});
});
