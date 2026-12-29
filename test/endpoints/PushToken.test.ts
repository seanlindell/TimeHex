import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockPushService } from "../helpers/mocks";
import type { IPushService } from "~~/app/utils/server/services/interfaces/IPushService";

const readBody = vi.fn();

vi.stubGlobal("defineEventHandler", <T>(handler: T) => handler);
vi.stubGlobal("createError", (input: { statusCode: number }) => Object.assign(new Error("http"), input));
vi.stubGlobal("requireUserSession", vi.fn(async () => ({ user: { id: 7 }, sessionVersion: 0 })));
vi.stubGlobal("clearUserSession", vi.fn());
vi.stubGlobal("readBody", readBody);

const { default: register } = await import("~~/server/api/user/pushtoken.post");
const { default: remove } = await import("~~/server/api/user/deletepushtoken.post");

describe("the push token endpoints", () => {
	let pushService: IPushService;

	function event(authorization: string | null) {
		const services: Record<string, unknown> = {
			pushService,
			apiKeyService: {
				authenticateApiKey: vi.fn().mockResolvedValue({
					id: 7, apiKeyId: 12, name: "u", email: "e", emailVerified: true, permission: "edit", suspendedUntil: null,
				}),
			},
			userService: { getAccountAccess: vi.fn().mockResolvedValue({ Exists: true, SessionVersion: 0, SuspendedUntil: null }) },
		};
		return {
			method: "POST",
			headers: new Headers(authorization === null ? {} : { Authorization: authorization }),
			context: { container: { resolve: (name: string) => services[name] } },
		} as unknown as Parameters<typeof register>[0];
	}

	beforeEach(() => {
		pushService = mockPushService();
		vi.mocked(pushService.registerToken).mockResolvedValue(true);
		vi.mocked(pushService.deleteToken).mockResolvedValue(true);
		readBody.mockResolvedValue({ platform: "ios", kind: "live_activity_start", token: "ab", apiKeyId: 99 });
	});

	it("register and delete for the calling key, whatever the body claims", async () => {
		expect(await register(event("key"))).toMatchObject({ Success: true });
		expect(pushService.registerToken).toHaveBeenCalledWith(12, { platform: "ios", kind: "live_activity_start", token: "ab" });

		expect(await remove(event("key"))).toMatchObject({ Success: true });
		expect(pushService.deleteToken).toHaveBeenCalledWith(12, "ab");
	});

	it("refuse a browser session, which is no device", async () => {
		expect(await register(event(null))).toMatchObject({ Success: false });
		expect(await remove(event(null))).toMatchObject({ Success: false });
		expect(pushService.registerToken).not.toHaveBeenCalled();
		expect(pushService.deleteToken).not.toHaveBeenCalled();
	});

	it("report a refusal, and take a body that is not an object as one", async () => {
		vi.mocked(pushService.registerToken).mockResolvedValue(false);
		readBody.mockResolvedValue([1]);
		expect(await register(event("key"))).toMatchObject({ Success: false });
	});
});
