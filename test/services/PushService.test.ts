import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PushService } from "~~/app/utils/server/services/PushService";
import type { IPushChannel, TimerPush } from "~~/app/utils/server/push/IPushChannel";
import type { IDevicePushTokenRepository } from "~~/app/utils/server/repositories/interfaces/IDevicePushTokenRepository";
import type { FlowWithBucket, IFlowRepository } from "~~/app/utils/server/repositories/interfaces/IFlowRepository";
import type { DevicePushToken } from "~~/shared/types/repository/DevicePushToken";
import { mockDevicePushTokenRepository, mockFlowRepository, mockTransactionManager } from "../helpers/mocks";

const NOW_S = 1_782_000_000;
const PHONE = 11;
const TABLET = 12;

function pushToken(apiKeyId: number, token: string): DevicePushToken {
	return { id: 1, api_key_id: apiKeyId, platform: "ios", kind: "live_activity_update", token, updated_at: 0 };
}

function running(description: string | null = "Draft"): FlowWithBucket {
	return {
		flow: { id: 1, user_id: 7, time_bucket_id: 5, description, start_time: NOW_S - 60 },
		bucket: { id: 5, user_id: 7, name: "Deep Work", code: "DW", color: "#22c55e", deleted: false },
	};
}

describe("PushService", () => {
	let tokens: IDevicePushTokenRepository;
	let flows: IFlowRepository;
	let channel: IPushChannel;
	let service: PushService;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(NOW_S * 1000);
		vi.spyOn(console, "error").mockImplementation(() => {});
		tokens = mockDevicePushTokenRepository();
		flows = mockFlowRepository();
		channel = {
			platform: "ios",
			isConfigured: vi.fn().mockReturnValue(true),
			acceptsToken: vi.fn().mockReturnValue(true),
			deliver: vi.fn().mockResolvedValue([]),
		};
		vi.mocked(tokens.getTokensByUserId).mockResolvedValue([pushToken(PHONE, "aa"), pushToken(TABLET, "bb")]);
		vi.mocked(flows.getCurrentFlowWithBucket).mockResolvedValue(running());
		service = new PushService({
			devicePushTokenRepository: tokens,
			flowRepository: flows,
			transactionManager: mockTransactionManager(),
			apnsLiveActivityChannel: channel,
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	async function settle(): Promise<void> {
		const idle = service.whenIdle();
		await vi.runAllTimersAsync();
		await idle;
	}

	/** What each delivery was about, as [API key, push]. */
	function deliveries(): [number, TimerPush][] {
		return vi.mocked(channel.deliver).mock.calls.map(([deviceTokens, push]) => [deviceTokens[0]!.api_key_id, push]);
	}

	describe("a timer change", () => {
		it("does nothing at all on a server without push", async () => {
			vi.mocked(channel.isConfigured).mockReturnValue(false);

			service.timerChanged(7, { started: true });
			service.bucketChanged(7, 5);
			await settle();

			expect(service.isAvailable("ios")).toBe(false);
			expect(tokens.getTokensByUserId).not.toHaveBeenCalled();
			expect(flows.getCurrentFlow).not.toHaveBeenCalled();
			expect(channel.deliver).not.toHaveBeenCalled();
		});

		it("sends every device the timer as it is stored", async () => {
			service.timerChanged(7, { started: true });
			await settle();

			const push: TimerPush = {
				timer: { bucketName: "Deep Work", bucketColor: "#22c55e", description: "Draft", startTime: NOW_S - 60 },
				started: true,
				timestamp: NOW_S,
			};
			expect(deliveries()).toEqual([[PHONE, push], [TABLET, push]]);
		});

		it("gives a device all of its tokens at once", async () => {
			const both: DevicePushToken[] = [pushToken(PHONE, "aa"), { ...pushToken(PHONE, "cc"), kind: "live_activity_start" }];
			vi.mocked(tokens.getTokensByUserId).mockResolvedValue(both);

			service.timerChanged(7);
			await settle();

			expect(channel.deliver).toHaveBeenCalledExactlyOnceWith(both, expect.anything());
		});

		it("says so when no timer is running, and treats an empty description as none", async () => {
			vi.mocked(flows.getCurrentFlowWithBucket).mockResolvedValueOnce(null).mockResolvedValue(running(""));

			service.timerChanged(7);
			await settle();
			service.timerChanged(7);
			await settle();

			expect(deliveries().map(([, push]) => push.timer)).toEqual([
				null, null,
				expect.objectContaining({ description: null }), expect.objectContaining({ description: null }),
			]);
		});

		it("leaves out the device that made the change", async () => {
			service.timerChanged(7, { apiKeyId: PHONE });
			await settle();

			expect(deliveries().map(([key]) => key)).toEqual([TABLET]);
		});

		it("reads no timer when nobody is left to tell", async () => {
			vi.mocked(tokens.getTokensByUserId).mockResolvedValue([pushToken(PHONE, "aa")]);

			service.timerChanged(7, { apiKeyId: PHONE });
			await settle();

			expect(flows.getCurrentFlowWithBucket).not.toHaveBeenCalled();
		});
	});

	describe("changes in quick succession", () => {
		it("sends what changed during a push together, a second later", async () => {
			service.timerChanged(7);
			await vi.advanceTimersByTimeAsync(0);
			service.timerChanged(7, { started: true });
			service.timerChanged(7);
			await settle();

			const phone = deliveries().filter(([key]) => key === PHONE).map(([, push]) => push);
			expect(phone.map(({ started, timestamp }) => [started, timestamp])).toEqual([[false, NOW_S], [true, NOW_S + 1]]);
		});

		it("tells both devices when each of them made one of the changes", async () => {
			service.timerChanged(7, { apiKeyId: PHONE });
			await vi.advanceTimersByTimeAsync(0);
			service.timerChanged(7, { apiKeyId: PHONE });
			service.timerChanged(7, { apiKeyId: TABLET });
			await settle();

			expect(deliveries().map(([key]) => key)).toEqual([TABLET, PHONE, TABLET]);
		});

		it("keeps accounts apart", async () => {
			let finish = () => {};
			vi.mocked(tokens.getTokensByUserId).mockImplementation(async (userId) => {
				if (userId === 7) await new Promise<void>((resolve) => { finish = resolve; });
				return [pushToken(userId, "aa")];
			});

			service.timerChanged(7);
			service.timerChanged(8);
			await vi.advanceTimersByTimeAsync(0);
			expect(deliveries().map(([key]) => key)).toEqual([8]);

			finish();
			await settle();
		});
	});

	describe("failures", () => {
		it("forgets the tokens a delivery gives back, whatever became of the others", async () => {
			vi.mocked(channel.deliver).mockRejectedValueOnce(new Error("bug")).mockResolvedValue(["bb"]);

			service.timerChanged(7);
			await settle();

			expect(tokens.deleteTokens).toHaveBeenCalledExactlyOnceWith(["bb"]);
		});

		it("survives a database that is gone, and works again after", async () => {
			vi.mocked(tokens.getTokensByUserId).mockRejectedValueOnce(new Error("no connection"));

			expect(() => service.timerChanged(7)).not.toThrow();
			await settle();
			expect(channel.deliver).not.toHaveBeenCalled();

			service.timerChanged(7);
			await settle();
			expect(channel.deliver).toHaveBeenCalledTimes(2);
		});
	});

	describe("a bucket change", () => {
		it("is sent only when the running timer uses the bucket", async () => {
			vi.mocked(flows.getCurrentFlow).mockResolvedValue(running().flow);

			service.bucketChanged(7, 6);
			await settle();
			expect(channel.deliver).not.toHaveBeenCalled();

			service.bucketChanged(7, 5);
			await settle();
			expect(deliveries().map(([, push]) => push.started)).toEqual([false, false]);
		});

		it("ignores a failed read", async () => {
			vi.mocked(flows.getCurrentFlow).mockRejectedValue(new Error("no connection"));

			service.bucketChanged(7, 5);
			await settle();
			expect(channel.deliver).not.toHaveBeenCalled();
		});
	});

	describe("registering a token", () => {
		const input = { platform: "ios", kind: "live_activity_start", token: "abcd" };

		it("saves it for the key, and takes it from anyone else", async () => {
			expect(await service.registerToken(PHONE, input)).toBe(true);
			expect(tokens.deleteTokenElsewhere).toHaveBeenCalledWith({ api_key_id: PHONE, kind: "live_activity_start", token: "abcd" });
			expect(tokens.upsertToken).toHaveBeenCalledWith({
				api_key_id: PHONE, platform: "ios", kind: "live_activity_start", token: "abcd", updated_at: NOW_S * 1000,
			});
		});

		it.each([
			["an unknown platform", { ...input, platform: "windows" }],
			["a platform with no delivery yet", { ...input, platform: "android" }],
			["an unknown kind", { ...input, kind: "alert" }],
			["a token that is not text", { ...input, token: 5 }],
		])("refuses %s", async (_name, refused) => {
			expect(await service.registerToken(PHONE, refused)).toBe(false);
			expect(tokens.upsertToken).not.toHaveBeenCalled();
		});

		it("refuses what the platform refuses, everything without push, and a key that is gone", async () => {
			vi.mocked(channel.acceptsToken).mockReturnValueOnce(false);
			expect(await service.registerToken(PHONE, input)).toBe(false);

			vi.mocked(channel.isConfigured).mockReturnValueOnce(false);
			expect(await service.registerToken(PHONE, input)).toBe(false);

			vi.mocked(tokens.lockApiKey).mockResolvedValue(false);
			expect(await service.registerToken(PHONE, input)).toBe(false);
			expect(tokens.upsertToken).not.toHaveBeenCalled();
		});

		it("deletes one on request, even on a server without push", async () => {
			vi.mocked(channel.isConfigured).mockReturnValue(false);
			vi.mocked(tokens.deleteTokenByApiKeyId).mockResolvedValue(true);

			expect(await service.deleteToken(PHONE, "abcd")).toBe(true);
			expect(tokens.deleteTokenByApiKeyId).toHaveBeenCalledWith(PHONE, "abcd");
			expect(await service.deleteToken(PHONE, undefined)).toBe(false);
		});
	});
});
