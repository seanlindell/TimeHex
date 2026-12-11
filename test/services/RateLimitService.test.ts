import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { RateLimitService } from "~~/app/utils/server/services/RateLimitService";
import { mockRateLimitViolationRepository } from "../helpers/mocks";
import type { IRateLimitViolationRepository } from "~~/app/utils/server/repositories/interfaces/IRateLimitViolationRepository";

// Capture every limiter constructed and share a single consume() mock across
// them so we can drive the outcome-mapping logic without a real Postgres store.
// (vi.hoisted + vi.mock are hoisted above the imports by Vitest.)
const { consumeMock, deleteMock, constructed } = vi.hoisted(() => ({
	consumeMock: vi.fn(),
	deleteMock: vi.fn(),
	constructed: [] as Array<Record<string, unknown>>,
}));

vi.mock("~~/shared/db", () => ({ db: { $client: { fake: "pool" } } }));

vi.mock("rate-limiter-flexible", () => ({
	RateLimiterPostgres: class {
		consume = consumeMock;
		delete: (key: string) => Promise<boolean>;
		constructor(opts: Record<string, unknown>) {
			constructed.push(opts);
			this.delete = (key: string) => deleteMock(opts.keyPrefix, key);
		}
	},
}));

describe("RateLimitService", () => {
	let service: RateLimitService;
	let rateLimitViolationRepository: IRateLimitViolationRepository;

	beforeEach(() => {
		constructed.length = 0;
		consumeMock.mockReset();
		deleteMock.mockReset().mockResolvedValue(true);
		vi.spyOn(console, "error").mockImplementation(() => {});
		rateLimitViolationRepository = mockRateLimitViolationRepository();
		vi.mocked(rateLimitViolationRepository.recordViolation).mockResolvedValue(true);
		service = new RateLimitService({ rateLimitViolationRepository });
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

	// The email-change password check is a password guess; while the store
	// cannot count attempts, refusing is the safe answer.
	it("fails closed for the email-change password check when the store errors", async () => {
		consumeMock.mockRejectedValue(new Error("db down"));

		const result = await service.consume("emailChangePassword", "7");

		expect(result).toEqual({ Allowed: false, RetryAfterSeconds: 60 });
		expect(console.error).toHaveBeenCalledTimes(1);
	});

	it("configures one limiter per action, all sharing the rate_limits table", () => {
		expect(constructed).toHaveLength(16);
		for (const opts of constructed) {
			expect(opts.tableName).toBe("rate_limits");
			expect(opts.tableCreated).toBe(true);
			expect(opts.storeType).toBe("pool");
		}
		const prefixes = constructed.map((o) => o.keyPrefix).sort();
		expect(prefixes).toEqual([
			"ap_ip",
			"crp_ip",
			"dap",
			"delete",
			"dt_email",
			"dt_ip",
			"ecp",
			"export",
			"fp_email",
			"fp_ip",
			"import",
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

	describe("violation logging", () => {

		it("logs an ip-keyed rejection, taking the source address from the key", async () => {
			consumeMock.mockRejectedValue({ msBeforeNext: 1000 });
			const before = Date.now();

			await service.consume("signupIp", "1.2.3.4");

			expect(rateLimitViolationRepository.recordViolation).toHaveBeenCalledWith({
				action: "signupIp",
				key: "1.2.3.4",
				key_type: "ip",
				source_ip: "1.2.3.4",
				window_start: expect.any(Number),
				first_seen_at: expect.any(Number),
				occurred_at: expect.any(Number),
			});
			const logged = vi.mocked(rateLimitViolationRepository.recordViolation).mock.calls[0]![0];
			expect(logged.occurred_at).toBeGreaterThanOrEqual(before);
			expect(logged.occurred_at).toBeLessThanOrEqual(Date.now());
			expect(logged.first_seen_at).toBe(logged.occurred_at);
		});

		// signupIp is a one-hour limit, so the row a rejection lands on is the
		// hour it happened in. This is what bounds the table: an attacker who
		// keeps hitting an exhausted limit bumps one row instead of adding rows.
		it("floors the window to the action's own limit period", async () => {
			consumeMock.mockRejectedValue({ msBeforeNext: 1000 });

			await service.consume("signupIp", "1.2.3.4");

			const hourMs = 60 * 60 * 1000;
			const logged = vi.mocked(rateLimitViolationRepository.recordViolation).mock.calls[0]![0];
			expect(logged.window_start % hourMs).toBe(0);
			expect(logged.window_start).toBeLessThanOrEqual(logged.occurred_at);
			expect(logged.occurred_at - logged.window_start).toBeLessThan(hourMs);
		});

		it("puts repeated rejections of one key in the same window row", async () => {
			consumeMock.mockRejectedValue({ msBeforeNext: 1000 });

			await service.consume("signupIp", "1.2.3.4");
			await service.consume("signupIp", "1.2.3.4");

			const calls = vi.mocked(rateLimitViolationRepository.recordViolation).mock.calls;
			expect(calls[0]![0].window_start).toBe(calls[1]![0].window_start);
		});

		it("records the key type for email- and user-keyed limits", async () => {
			consumeMock.mockRejectedValue({ msBeforeNext: 1000 });

			await service.consume("loginEmail", "user@example.com", "5.6.7.8");
			await service.consume("verificationEmail", "42");

			expect(rateLimitViolationRepository.recordViolation).toHaveBeenNthCalledWith(
				1,
				expect.objectContaining({ action: "loginEmail", key_type: "email", source_ip: "5.6.7.8" }),
			);
			// No address passed and the key isn't one, so there is nothing to record.
			expect(rateLimitViolationRepository.recordViolation).toHaveBeenNthCalledWith(
				2,
				expect.objectContaining({ action: "verificationEmail", key: "42", key_type: "user", source_ip: null }),
			);
		});

		it("logs nothing when the request is allowed", async () => {
			consumeMock.mockResolvedValue({ remainingPoints: 4 });

			await service.consume("loginIp", "1.2.3.4");

			expect(rateLimitViolationRepository.recordViolation).not.toHaveBeenCalled();
		});

		// The limiter already failed open; logging that non-event would turn a
		// storage outage into a flood of rows that mean nothing.
		it("logs nothing when the limiter itself errored", async () => {
			consumeMock.mockRejectedValue(new Error("db down"));

			await service.consume("loginIp", "1.2.3.4");

			expect(rateLimitViolationRepository.recordViolation).not.toHaveBeenCalled();
		});

		it("still rejects when the log write fails, and does not reject the caller's promise", async () => {
			consumeMock.mockRejectedValue({ msBeforeNext: 1000 });
			vi.mocked(rateLimitViolationRepository.recordViolation).mockRejectedValue(new Error("log table gone"));

			expect(await service.consume("loginIp", "1.2.3.4")).toEqual({
				Allowed: false,
				RetryAfterSeconds: 1,
			});

			// The rejection is handled asynchronously; let the microtask queue drain.
			await Promise.resolve();
			await Promise.resolve();
			expect(console.error).toHaveBeenCalledTimes(1);
		});

		it("survives a repository that throws synchronously", async () => {
			consumeMock.mockRejectedValue({ msBeforeNext: 1000 });
			vi.mocked(rateLimitViolationRepository.recordViolation).mockImplementation(() => {
				throw new Error("no db at all");
			});

			expect(await service.consume("loginIp", "1.2.3.4")).toEqual({
				Allowed: false,
				RetryAfterSeconds: 1,
			});
			expect(console.error).toHaveBeenCalledTimes(1);
		});

		// The rejected caller is already waiting on nothing useful; the log write
		// must not be on that path, or a slow insert becomes a slow 429.
		it("does not wait for the write before answering", async () => {
			consumeMock.mockRejectedValue({ msBeforeNext: 1000 });
			let settle: (() => void) | undefined;
			let written = false;
			vi.mocked(rateLimitViolationRepository.recordViolation).mockReturnValue(
				new Promise<boolean>((resolve) => {
					settle = () => { written = true; resolve(true); };
				}),
			);

			expect(await service.consume("loginIp", "1.2.3.4")).toEqual({
				Allowed: false,
				RetryAfterSeconds: 1,
			});
			expect(written).toBe(false);

			settle?.();
		});
	});

	// Account deletion (#283: SEC-15, INT-5).
	describe("forgetting a deleted account", () => {
		it("deletes the violations keyed on its id and on its normalized email", async () => {
			vi.mocked(rateLimitViolationRepository.deleteViolationsByKeys).mockResolvedValue(3);

			await service.deleteAccountViolations(7, "  Sean@Example.com ");

			expect(rateLimitViolationRepository.deleteViolationsByKeys).toHaveBeenCalledWith([
				{ keyType: "user", key: "7" },
				{ keyType: "email", key: "sean@example.com" },
			]);
		});

		it("clears every user- and email-keyed counter, and no IP-keyed one", async () => {
			await service.clearAccountLimits(7, "Sean@Example.com");

			const cleared = deleteMock.mock.calls.map(([prefix, key]) => `${prefix}:${key}`).sort();
			expect(cleared).toEqual([
				"dap:7",
				"delete:7",
				"dt_email:sean@example.com",
				"ecp:7",
				"export:7",
				"fp_email:sean@example.com",
				"import:7",
				"li_email:sean@example.com",
				"reset:7",
				"verify:7",
			]);
		});

		it("logs rather than throws when a counter cannot be cleared", async () => {
			deleteMock.mockRejectedValueOnce(new Error("db down"));

			await expect(service.clearAccountLimits(7, "s@example.com")).resolves.toBeUndefined();
			expect(console.error).toHaveBeenCalledTimes(1);
			expect(deleteMock).toHaveBeenCalledTimes(10);
		});
	});

	it("fails closed for the account-deletion proof when the store errors", async () => {
		consumeMock.mockRejectedValue(new Error("db down"));

		expect(await service.consume("accountDeletionProof", "7")).toEqual({ Allowed: false, RetryAfterSeconds: 60 });
	});
});
