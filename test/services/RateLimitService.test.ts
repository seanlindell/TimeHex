import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { RateLimitService } from "~~/app/utils/server/services/RateLimitService";

// Capture every limiter constructed and share a single consume() mock across
// them so we can drive the outcome-mapping logic without a real Postgres store.
// (vi.hoisted + vi.mock are hoisted above the imports by Vitest.)
const { consumeMock, constructed } = vi.hoisted(() => ({
	consumeMock: vi.fn(),
	constructed: [] as Array<Record<string, unknown>>,
}));

vi.mock("~~/shared/db", () => ({ db: { $client: { fake: "pool" } } }));

vi.mock("rate-limiter-flexible", () => ({
	RateLimiterPostgres: class {
		consume = consumeMock;
		constructor(opts: Record<string, unknown>) {
			constructed.push(opts);
		}
	},
}));

describe("RateLimitService", () => {
	let service: RateLimitService;

	beforeEach(() => {
		constructed.length = 0;
		consumeMock.mockReset();
		vi.spyOn(console, "error").mockImplementation(() => {});
		service = new RateLimitService();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("allows the request and consumes one point when under the limit", async () => {
		consumeMock.mockResolvedValue({ remainingPoints: 4 });

		const result = await service.consume("verificationEmail", "7");

		expect(result).toEqual({ Allowed: true, RetryAfterSeconds: 0 });
		expect(consumeMock).toHaveBeenCalledWith("7", 1);
	});

	it("blocks and rounds msBeforeNext up to whole seconds when the limit is hit", async () => {
		consumeMock.mockRejectedValue({ msBeforeNext: 1500 });

		expect(await service.consume("forgotPasswordEmail", "user@example.com")).toEqual({
			Allowed: false,
			RetryAfterSeconds: 2,
		});
	});

	it("reports at least a 1s retry even when msBeforeNext is zero", async () => {
		consumeMock.mockRejectedValue({ msBeforeNext: 0 });

		expect(await service.consume("forgotPasswordIp", "1.2.3.4")).toEqual({
			Allowed: false,
			RetryAfterSeconds: 1,
		});
	});

	it("fails open and logs when the underlying store errors", async () => {
		consumeMock.mockRejectedValue(new Error("db down"));

		const result = await service.consume("passwordResetEmail", "7");

		expect(result).toEqual({ Allowed: true, RetryAfterSeconds: 0 });
		expect(console.error).toHaveBeenCalledTimes(1);
	});

	it("configures one limiter per action, all sharing the rate_limits table", () => {
		expect(constructed).toHaveLength(13);
		for (const opts of constructed) {
			expect(opts.tableName).toBe("rate_limits");
			expect(opts.tableCreated).toBe(true);
			expect(opts.storeType).toBe("pool");
		}
		const prefixes = constructed.map((o) => o.keyPrefix).sort();
		expect(prefixes).toEqual([
			"ap_ip",
			"crp_ip",
			"delete",
			"dt_email",
			"dt_ip",
			"export",
			"fp_email",
			"fp_ip",
			"li_email",
			"li_ip",
			"reset",
			"su_ip",
			"verify",
		]);
	});

	// Every prefix namespaces its keys inside the one shared rate_limits table,
	// so a collision would silently merge two unrelated limits.
	it("gives every limiter a distinct key prefix", () => {
		const prefixes = constructed.map((o) => o.keyPrefix);
		expect(new Set(prefixes).size).toBe(prefixes.length);
	});

	it("throttles signup by IP rather than deferring to a CAPTCHA", async () => {
		consumeMock.mockRejectedValue({ msBeforeNext: 60_000 });

		expect(await service.consume("signupIp", "1.2.3.4")).toEqual({
			Allowed: false,
			RetryAfterSeconds: 60,
		});
		expect(consumeMock).toHaveBeenCalledWith("1.2.3.4", 1);
	});
});
