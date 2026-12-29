import { logServerError } from "~~/shared/server/errorLog";
import type { DevicePushToken, PushPlatform, PushTokenKind } from "~~/shared/types/repository/DevicePushToken";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { IPushChannel, PushedTimer } from "../push/IPushChannel";
import type { IDevicePushTokenRepository } from "../repositories/interfaces/IDevicePushTokenRepository";
import type { FlowWithBucket, IFlowRepository } from "../repositories/interfaces/IFlowRepository";
import type { IPushService, PushTokenInput, TimerChange } from "./interfaces/IPushService";

const TOKEN_KINDS: Record<PushPlatform, readonly PushTokenKind[]> = {
    ios: ["live_activity_update", "live_activity_start"],
    android: [],
};

interface PushServiceDependencies {
  devicePushTokenRepository: IDevicePushTokenRepository;
  flowRepository: IFlowRepository;
  transactionManager: ITransactionManager;
  apnsLiveActivityChannel: IPushChannel;
}

/** The changes waiting to be sent to one account's devices, taken together. */
type PendingChange = { started: boolean; apiKeyId: number | null };

export class PushService implements IPushService {

    private devicePushTokenRepository: IDevicePushTokenRepository;
    private flowRepository: IFlowRepository;
    private transactionManager: ITransactionManager;
    private channels: IPushChannel[];

    private pending = new Map<number, PendingChange>();
    /** One run per account at a time, by user id. */
    private runs = new Map<number, Promise<void>>();
    private bucketChecks = new Set<Promise<void>>();

    constructor({ devicePushTokenRepository, flowRepository, transactionManager, apnsLiveActivityChannel }: PushServiceDependencies) {
        this.devicePushTokenRepository = devicePushTokenRepository;
        this.flowRepository = flowRepository;
        this.transactionManager = transactionManager;
        this.channels = [apnsLiveActivityChannel];
    }

    isAvailable(platform: PushPlatform): boolean {
        return this.configuredChannel(platform) !== undefined;
    }

    async registerToken(apiKeyId: number, input: PushTokenInput): Promise<boolean> {
        const { platform, kind, token } = input;
        if (platform !== "ios" && platform !== "android") return false;
        const knownKind = TOKEN_KINDS[platform].find((candidate) => candidate === kind);
        if (knownKind === undefined || typeof token !== "string") return false;
        if (this.configuredChannel(platform)?.acceptsToken(knownKind, token) !== true) return false;

        return await this.transactionManager.run(async () => {
            if (!(await this.devicePushTokenRepository.lockApiKey(apiKeyId))) return false;

            await this.devicePushTokenRepository.deleteTokenElsewhere({ api_key_id: apiKeyId, kind: knownKind, token });
            await this.devicePushTokenRepository.upsertToken({
                api_key_id: apiKeyId,
                platform,
                kind: knownKind,
                token,
                updated_at: Date.now(),
            });
            return true;
        });
    }

    async deleteToken(apiKeyId: number, token: unknown): Promise<boolean> {
        if (typeof token !== "string" || token.length === 0) return false;
        return await this.devicePushTokenRepository.deleteTokenByApiKeyId(apiKeyId, token);
    }

    timerChanged(userId: number, change: TimerChange = {}): void {
        if (!this.channels.some((channel) => channel.isConfigured())) return;

        const apiKeyId = change.apiKeyId ?? null;
        const waiting = this.pending.get(userId);
        this.pending.set(userId, {
            started: change.started === true || waiting?.started === true,
            // Changes from two places: neither device has seen the other's.
            apiKeyId: waiting === undefined || waiting.apiKeyId === apiKeyId ? apiKeyId : null,
        });

        if (!this.runs.has(userId)) {
            this.runs.set(userId, this.run(userId));
        }
    }

    bucketChanged(userId: number, bucketId: number): void {
        if (!this.channels.some((channel) => channel.isConfigured())) return;

        const check = this.flowRepository.getCurrentFlow(userId)
            .then((flow) => {
                if (flow?.time_bucket_id === bucketId) this.timerChanged(userId);
            })
            .catch((error) => logServerError("PushService: reading the timer after a bucket change failed", error))
            .finally(() => this.bucketChecks.delete(check));
        this.bucketChecks.add(check);
    }

    async whenIdle(): Promise<void> {
        while (this.bucketChecks.size > 0 || this.runs.size > 0) {
            await Promise.all([...this.bucketChecks, ...this.runs.values()]);
        }
    }

    /**
     * Sends the account's changes one round at a time, at most one a second.
     * Changes made meanwhile are sent together in the next round. The rounds
     * give every push a later `timestamp` than the one before, which is how a
     * device tells which of two that arrive out of order is current; it counts
     * in whole seconds. Never rejects.
     */
    private async run(userId: number): Promise<void> {
        for (let change = this.take(userId); change !== undefined; change = this.take(userId)) {
            const timestamp = Math.floor(Date.now() / 1000);
            try {
                await this.push(userId, change, timestamp);
            } catch (error) {
                logServerError("PushService: pushing a timer change failed", error);
            }
            await sleep((timestamp + 1) * 1000 - Date.now());
        }
        // Nothing awaits between the last `take` and here, so no change can
        // slip in unseen.
        this.runs.delete(userId);
    }

    private take(userId: number): PendingChange | undefined {
        const change = this.pending.get(userId);
        this.pending.delete(userId);
        return change;
    }

    private async push(userId: number, change: PendingChange, timestamp: number): Promise<void> {
        const tokens = (await this.devicePushTokenRepository.getTokensByUserId(userId))
            .filter((token) => change.apiKeyId === null || token.api_key_id !== change.apiKeyId);
        if (tokens.length === 0) return;

        // Read now rather than handed over with the change, so that whichever
        // push is sent last tells the truth.
        const timer = toPushedTimer(await this.flowRepository.getCurrentFlowWithBucket(userId));

        const devices = new Map<number, DevicePushToken[]>();
        for (const token of tokens) {
            devices.set(token.api_key_id, [...devices.get(token.api_key_id) ?? [], token]);
        }

        const deliveries = await Promise.allSettled([...devices.values()].map(async (deviceTokens) => {
            const channel = this.configuredChannel(deviceTokens[0]!.platform);
            return await channel?.deliver(deviceTokens, { timer, started: change.started, timestamp }) ?? [];
        }));

        const spent: string[] = [];
        for (const delivery of deliveries) {
            if (delivery.status === "fulfilled") spent.push(...delivery.value);
            else logServerError("PushService: a delivery failed", delivery.reason);
        }
        if (spent.length > 0) await this.devicePushTokenRepository.deleteTokens(spent);
    }

    private configuredChannel(platform: PushPlatform): IPushChannel | undefined {
        return this.channels.find((channel) => channel.platform === platform && channel.isConfigured());
    }
}

function toPushedTimer(current: FlowWithBucket | null): PushedTimer | null {
    if (current === null) return null;
    return {
        bucketName: current.bucket?.name ?? "Tracking",
        bucketColor: current.bucket?.color ?? null,
        description: current.flow.description || null,
        startTime: current.flow.start_time,
    };
}

async function sleep(milliseconds: number): Promise<void> {
    if (milliseconds <= 0) return;
    // Unreferenced, so a pause never holds up a shutdown.
    await new Promise<void>((resolve) => setTimeout(resolve, milliseconds).unref());
}
