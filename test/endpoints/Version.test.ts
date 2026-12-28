import { describe, expect, it, vi } from "vitest";
import { API_VERSION, MINIMUM_CLIENT_API_VERSION } from "~~/shared/api/changelog";

// GET /api/version is asked before anyone has signed in, and by apps that can
// no longer be changed: its two fields are fixed for good.

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);

const handler = (await import("~~/server/api/version.get")).default as unknown as (event: unknown) => unknown;

describe("GET /api/version", () => {
	it("answers the two version numbers, and nothing about the release, without an account", () => {
		expect(handler({ context: {} })).toEqual({
			ApiVersion: API_VERSION,
			MinimumClientApiVersion: MINIMUM_CLIENT_API_VERSION,
		});
	});
});
