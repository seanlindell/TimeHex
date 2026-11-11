import { beforeEach, describe, expect, it, vi } from "vitest";

// GET /api/health is what the Docker HEALTHCHECK calls. It must answer without
// a session or API key, and say nothing beyond a fixed status word.

const setResponseStatus = vi.fn();
const setResponseHeader = vi.fn();

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("setResponseStatus", setResponseStatus);
vi.stubGlobal("setResponseHeader", setResponseHeader);

const handler = (await import("~~/server/api/health.get")).default as unknown as (
	event: unknown,
) => Promise<{ Status: string }>;

const healthService = { isHealthy: vi.fn() };

function event() {
	return { context: { container: { resolve: (name: string) => (name === "healthService" ? healthService : undefined) } } };
}

describe("GET /api/health", () => {
	beforeEach(() => {
		setResponseStatus.mockReset();
		setResponseHeader.mockReset();
		healthService.isHealthy.mockReset();
	});

	it("answers 200 when the instance is healthy", async () => {
		healthService.isHealthy.mockResolvedValue(true);

		expect(await handler(event())).toEqual({ Status: "ok" });
		expect(setResponseStatus).toHaveBeenCalledWith(expect.anything(), 200);
	});

	it("answers 503 with nothing but a status word when it is not", async () => {
		healthService.isHealthy.mockResolvedValue(false);

		expect(await handler(event())).toEqual({ Status: "unavailable" });
		expect(setResponseStatus).toHaveBeenCalledWith(expect.anything(), 503);
	});

	it("is never cached", async () => {
		healthService.isHealthy.mockResolvedValue(true);

		await handler(event());

		expect(setResponseHeader).toHaveBeenCalledWith(expect.anything(), "Cache-Control", "no-store");
	});
});
