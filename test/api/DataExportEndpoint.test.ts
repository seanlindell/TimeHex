import { beforeEach, describe, expect, it, vi } from "vitest";

const authorizeRequest = vi.fn();

vi.mock("~/utils/authorizeRequest", () => ({ default: authorizeRequest }));

describe("GET /api/export", () => {
	const getQuery = vi.fn();
	const setResponseHeaders = vi.fn();
	const exportData = vi.fn();

	beforeEach(() => {
		vi.resetModules();
		vi.clearAllMocks();
		vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
		vi.stubGlobal("getQuery", getQuery);
		vi.stubGlobal("setResponseHeaders", setResponseHeaders);
		vi.stubGlobal("createError", (input: unknown) => input);
		authorizeRequest.mockResolvedValue({ id: 7 });
	});

	it.each(["json", "csv"] as const)(
		"authorizes and downloads the %s service export",
		async (format) => {
			getQuery.mockReturnValue({ format });
			exportData.mockResolvedValue({
				Content: `${format} content`,
				ContentType:
					format === "json"
						? "application/json; charset=utf-8"
						: "text/csv; charset=utf-8",
				FileName: `timehex-export-2026-08-15.${format}`,
			});
			const event = {
				context: {
					container: { resolve: vi.fn().mockReturnValue({ exportData }) },
				},
			};
			const { default: handler } = await import("~~/server/api/export.get");

			const result = await handler(event as never);

			expect(authorizeRequest).toHaveBeenCalledWith(event);
			expect(event.context.container.resolve).toHaveBeenCalledWith(
				"dataExportService",
			);
			expect(exportData).toHaveBeenCalledWith(7, format);
			expect(setResponseHeaders).toHaveBeenCalledWith(event, {
				"Content-Type":
					format === "json"
						? "application/json; charset=utf-8"
						: "text/csv; charset=utf-8",
				"Content-Disposition": `attachment; filename="timehex-export-2026-08-15.${format}"`,
			});
			expect(result).toBe(`${format} content`);
		},
	);

	it("defaults to JSON when format is omitted", async () => {
		getQuery.mockReturnValue({});
		exportData.mockResolvedValue({
			Content: "{}",
			ContentType: "application/json; charset=utf-8",
			FileName: "export.json",
		});
		const event = {
			context: {
				container: { resolve: vi.fn().mockReturnValue({ exportData }) },
			},
		};
		const { default: handler } = await import("~~/server/api/export.get");

		await handler(event as never);

		expect(exportData).toHaveBeenCalledWith(7, "json");
	});

	it("rejects an unsupported format after authorization", async () => {
		getQuery.mockReturnValue({ format: "xml" });
		const event = {
			context: {
				container: { resolve: vi.fn().mockReturnValue({ exportData }) },
			},
		};
		const { default: handler } = await import("~~/server/api/export.get");

		await expect(handler(event as never)).rejects.toMatchObject({
			statusCode: 400,
			statusMessage: "format must be json or csv",
		});

		expect(authorizeRequest).toHaveBeenCalledWith(event);
		expect(exportData).not.toHaveBeenCalled();
	});
});
