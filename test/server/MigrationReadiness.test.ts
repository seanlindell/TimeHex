import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { createEvent } from "h3";
import { afterEach, expect, it, vi } from "vitest";
import { migrationStatus, setMigrationStatus } from "ls-layerbase/server/utils/migrationState";
import readiness from "../../server/middleware/02.migrationReadiness";

const initial = migrationStatus();
afterEach(() => {
	setMigrationStatus(initial);
	vi.unstubAllGlobals();
});

function request(path: string) {
	vi.stubGlobal("useRuntimeConfig", () => ({ app: { baseURL: "/time/" } }));
	const req = new IncomingMessage(new Socket());
	req.url = path;
	return createEvent(req, new ServerResponse(req));
}

it.each(["pending", "running", "failed"] as const)("blocks API and SSR during %s migrations but leaves health to its probe", async status => {
	setMigrationStatus(status);
	for (const path of ["/time/api/utilities/timezones", "/time/dashboard"]) {
		const event = request(path);
		expect(await readiness(event)).toEqual({ Status: "unavailable" });
		expect(event.node.res.statusCode).toBe(503);
		expect(event.node.res.getHeader("Retry-After")).toBe(2);
		expect(event.node.res.getHeader("Cache-Control")).toBe("no-store");
	}
	expect(await readiness(request("/time/api/health/?probe=1"))).toBeUndefined();
});

it("lets handlers run as soon as migrations finish", async () => {
	setMigrationStatus("done");
	const event = request("/time/api/utilities/timezones");
	expect(await readiness(event)).toBeUndefined();
	expect(event.node.res.getHeader("Retry-After")).toBeUndefined();
});
