import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLazyHealthProbe } from "ls-layerbase/server/utils/healthProbe";
import { markMigrated, setMigrationStatus } from "ls-layerbase/server/utils/migrationState";

// GET /api/health is what the Docker HEALTHCHECK calls. It must answer without
// a session or API key, and say nothing beyond a fixed status word. The probe
// behind it (readiness, timeout, one ping at a time) is LS Layerbase's and is
// tested there; this pins the route's own contract and its wiring to the
// layer's migration state and to `healthRepository`.

const setResponseStatus = vi.fn();
const setResponseHeader = vi.fn();
const healthRepository = { ping: vi.fn() };

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("setResponseStatus", setResponseStatus);
vi.stubGlobal("setResponseHeader", setResponseHeader);
vi.stubGlobal("createLazyHealthProbe", createLazyHealthProbe);
vi.stubGlobal("resolve", (name: string) => (name === "healthRepository" ? healthRepository : undefined));

const handler = (await import("~~/server/api/health.get")).default as unknown as (
	event: unknown,
) => Promise<{ Status: string }>;

const event = {};

describe("GET /api/health", () => {
	beforeEach(() => {
		setResponseStatus.mockReset();
		setResponseHeader.mockReset();
		healthRepository.ping.mockReset();
		markMigrated();
		vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(console, "info").mockImplementation(() => {});
	});

	it("answers 200 when the migrations are done and the database answers", async () => {
		healthRepository.ping.mockResolvedValue(undefined);

		expect(await handler(event)).toEqual({ Status: "ok" });
		expect(setResponseStatus).toHaveBeenCalledWith(event, 200);
	});

	it("answers 503 with nothing but a status word when the database does not", async () => {
		healthRepository.ping.mockRejectedValue(new Error("connection refused to 10.0.0.5"));

		expect(await handler(event)).toEqual({ Status: "unavailable" });
		expect(setResponseStatus).toHaveBeenCalledWith(event, 503);
	});

	it("answers 503 while the boot-time migrations are still running, without querying", async () => {
		setMigrationStatus("running");

		expect(await handler(event)).toEqual({ Status: "unavailable" });
		expect(setResponseStatus).toHaveBeenCalledWith(event, 503);
		expect(healthRepository.ping).not.toHaveBeenCalled();
	});

	it("is never cached", async () => {
		healthRepository.ping.mockResolvedValue(undefined);

		await handler(event);

		expect(setResponseHeader).toHaveBeenCalledWith(event, "Cache-Control", "no-store");
	});
});
