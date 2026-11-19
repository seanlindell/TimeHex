import { beforeEach, describe, expect, it, vi } from "vitest";

// POST /api/user/settings. Hackathon security review S1: a request carrying
// only an `Authorization` API key used to leave with a browser session cookie,
// which then opened the session-only routes (new API keys, provider links)
// that a key is deliberately kept out of. The real `authorizeRequest` runs
// here; only the Nitro auto-imports are stubbed.

const setUserSession = vi.fn();
const requireUserSession = vi.fn();
const readBody = vi.fn();
const verifyPassword = vi.fn();
const consume = vi.fn();

class MockHttpError extends Error {
	statusCode: number;
	constructor(input: { statusCode: number; statusMessage: string }) {
		super(input.statusMessage);
		this.statusCode = input.statusCode;
	}
}

vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
vi.stubGlobal("setUserSession", setUserSession);
vi.stubGlobal("requireUserSession", requireUserSession);
vi.stubGlobal("readBody", readBody);
vi.stubGlobal("verifyPassword", verifyPassword);
vi.stubGlobal("getClientIp", () => "203.0.113.9");
vi.stubGlobal("createError", (input: { statusCode: number; statusMessage: string }) => new MockHttpError(input));

const settingsHandler = (await import("~~/server/api/user/settings.post")).default as unknown as (
	event: unknown,
) => Promise<{ Success: boolean; Message: string }>;

describe("POST /api/user/settings", () => {
	const body = {
		username: "victim",
		email: "victim@example.com",
		timeZoneId: 1,
		entryFillType: "end_time",
		percentage_calculation_type: "weight_per_goal",
	};
	let services: Record<string, unknown>;
	let updateUserSettings: ReturnType<typeof vi.fn>;

	const eventWith = (headers: Record<string, string>) => ({
		method: "POST",
		headers: new Headers(headers),
		context: { container: { resolve: (name: string) => services[name] } },
	});

	beforeEach(() => {
		vi.clearAllMocks();
		updateUserSettings = vi.fn().mockResolvedValue({ Success: true, Message: "ok", MarkEmailVerified: true });
		consume.mockResolvedValue({ Allowed: true, RetryAfterSeconds: 0 });
		services = {
			apiKeyService: {
				authenticateApiKey: vi.fn().mockResolvedValue({
					id: 7,
					name: "victim",
					email: "victim@example.com",
					emailVerified: true,
					permission: "edit",
					suspendedUntil: null,
				}),
			},
			userService: {
				getActiveSuspension: vi.fn().mockResolvedValue(null),
				getUserById: vi.fn().mockResolvedValue({ Id: 7, Password: "stored-hash" }),
			},
			rateLimitService: { consume },
			settingsService: { updateUserSettings },
		};
		readBody.mockResolvedValue(body);
	});

	it("never gives a request authorized by an API key a browser session", async () => {
		const result = await settingsHandler(eventWith({ Authorization: "leaked-integration-key" }));

		expect(result.Success).toBe(true);
		expect(requireUserSession).not.toHaveBeenCalled();
		expect(setUserSession).not.toHaveBeenCalled();
		// ...and tells the service the request proved nothing beyond the key.
		expect(updateUserSettings.mock.calls[0]![2]).toEqual({ VerifiedPasswordHash: null, BrowserSignedInAt: null });
	});

	it("refreshes the profile in an existing browser session, keeping its sign-in time", async () => {
		const signedInAt = "2026-11-17T06:00:00.000Z";
		requireUserSession.mockResolvedValue({
			user: { id: 7, username: "victim", email: "victim@example.com", emailVerified: true },
			loggedInAt: signedInAt,
		});

		await settingsHandler(eventWith({}));

		expect(updateUserSettings.mock.calls[0]![2]).toEqual({
			VerifiedPasswordHash: null,
			BrowserSignedInAt: Date.parse(signedInAt),
		});
		expect(setUserSession).toHaveBeenCalledTimes(1);
		const written = setUserSession.mock.calls[0]![1] as Record<string, unknown>;
		expect(written).toEqual({
			user: { id: 7, username: "victim", email: "victim@example.com", emailVerified: true },
		});
	});

	it("checks a submitted current password against the stored hash, rate-limited per account", async () => {
		readBody.mockResolvedValue({ ...body, email: "new@example.com", currentPassword: "hunter2" });
		verifyPassword.mockResolvedValue(true);

		await settingsHandler(eventWith({ Authorization: "key" }));

		expect(consume).toHaveBeenCalledWith("emailChangePassword", "7", "203.0.113.9");
		expect(verifyPassword).toHaveBeenCalledWith("stored-hash", "hunter2");
		// The hash it matched, so the save can insist the account still has it.
		expect(updateUserSettings.mock.calls[0]![2]).toEqual({ VerifiedPasswordHash: "stored-hash", BrowserSignedInAt: null });
	});

	it("stops checking passwords once the per-account limit is spent", async () => {
		readBody.mockResolvedValue({ ...body, email: "new@example.com", currentPassword: "guess" });
		consume.mockResolvedValue({ Allowed: false, RetryAfterSeconds: 60 });

		const result = await settingsHandler(eventWith({ Authorization: "key" }));

		expect(result.Success).toBe(false);
		expect(verifyPassword).not.toHaveBeenCalled();
		expect(updateUserSettings).not.toHaveBeenCalled();
	});
});
