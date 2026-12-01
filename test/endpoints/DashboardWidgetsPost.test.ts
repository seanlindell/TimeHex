import { beforeEach, describe, expect, it, vi } from "vitest";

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
});
