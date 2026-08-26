import { beforeEach, describe, expect, it, vi } from "vitest";

// The two endpoints that authenticate with `requireUserSession` directly
// rather than through `authorizeRequest` — session-only by design, so the
// suspension gate has to be applied by hand and is easy to forget. These tests
// exist so that "suspension stops every request" stays true of them.
//
// Note the real `assertAccountNotSuspended` is used, not a mock: the thing
// under test is whether these handlers actually call it.

const requireUserSession = vi.fn();
const sendRedirect = vi.fn((_event: unknown, location: string) => location);
const setCookie = vi.fn();
const readBody = vi.fn();

class MockHttpError extends Error {
	statusCode: number;
	data: unknown;

	constructor(input: { statusCode: number; statusMessage: string; data: unknown }) {
		super(input.statusMessage);
		this.statusCode = input.statusCode;
		this.data = input.data;
	}
}

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("sendRedirect", sendRedirect);
vi.stubGlobal("setCookie", setCookie);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string; data: unknown }) => new MockHttpError(input));

const appleLinkHandler = (await import("~~/server/api/auth/applelink.get")).default as unknown as (
	event: unknown,
) => Promise<string>;
const newApiKeyHandler = (await import("~~/server/api/user/newApiKey.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean }>;

const appleAuthService = { createLinkToken: vi.fn() };
const apiKeyService = { createApiKey: vi.fn() };

function eventFor(suspendedUntil: number | null) {
	const userService = { getActiveSuspension: vi.fn().mockResolvedValue(suspendedUntil) };
	const services: Record<string, unknown> = { userService, appleAuthService, apiKeyService };

	return { context: { container: { resolve: (name: string) => services[name] } } };
}

describe("the suspension gate on session-only endpoints", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		requireUserSession.mockResolvedValue({ user: { id: 7 } });
		readBody.mockResolvedValue({ name: "laptop", permission: "edit" });
		appleAuthService.createLinkToken.mockResolvedValue("signed-user-7");
		apiKeyService.createApiKey.mockResolvedValue({ Id: 1, Key: "k" });
	});

	// Minting a key while suspended is the worst of the two: the key is dead on
	// arrival (authorizeRequest rejects it) but the account still gets a write.
	it("stops a suspended user minting an API key", async () => {
		const error = await newApiKeyHandler(eventFor(Date.now() + 60_000)).catch((e: MockHttpError) => e);

		expect(error).toBeInstanceOf(MockHttpError);
		expect((error as MockHttpError).statusCode).toBe(403);
		expect((error as MockHttpError).data).toMatchObject({ code: "account_suspended" });
		expect(apiKeyService.createApiKey).not.toHaveBeenCalled();
	});

	it("stops a suspended user starting an Apple account link", async () => {
		const error = await appleLinkHandler(eventFor(Date.now() + 60_000)).catch((e: MockHttpError) => e);

		expect(error).toBeInstanceOf(MockHttpError);
		expect((error as MockHttpError).statusCode).toBe(403);
		expect(appleAuthService.createLinkToken).not.toHaveBeenCalled();
		expect(setCookie).not.toHaveBeenCalled();
	});

	it("lets an unsuspended user through both", async () => {
		expect(await newApiKeyHandler(eventFor(null))).toMatchObject({ Success: true });
		expect(apiKeyService.createApiKey).toHaveBeenCalledWith(7, "laptop", "edit");

		await appleLinkHandler(eventFor(null));
		expect(appleAuthService.createLinkToken).toHaveBeenCalledWith(7);
	});
});
