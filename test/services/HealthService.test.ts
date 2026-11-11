import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { HealthService, HEALTH_CHECK_DATABASE_TIMEOUT_MS } from "~~/app/utils/server/services/HealthService";
import { mockHealthRepository } from "../helpers/mocks";
import type { IHealthRepository } from "~~/app/utils/server/repositories/interfaces/IHealthRepository";

describe("HealthService", () => {
	let healthRepository: IHealthRepository;
	let service: HealthService;

	beforeEach(() => {
		healthRepository = mockHealthRepository();
		vi.mocked(healthRepository.haveMigrationsBeenApplied).mockReturnValue(true);
		vi.mocked(healthRepository.ping).mockResolvedValue();
		service = new HealthService({ healthRepository });
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(console, "info").mockImplementation(() => {});
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("is healthy when the migrations have run and the database answers", async () => {
		expect(await service.isHealthy()).toBe(true);
		expect(healthRepository.ping).toHaveBeenCalledTimes(1);
	});

	it("is unhealthy while the boot-time migrations are still running, without querying", async () => {
		vi.mocked(healthRepository.haveMigrationsBeenApplied).mockReturnValue(false);

		expect(await service.isHealthy()).toBe(false);
		expect(healthRepository.ping).not.toHaveBeenCalled();
	});

	it("is unhealthy, and does not throw, when the database query fails", async () => {
		vi.mocked(healthRepository.ping).mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.2:5432"));

		expect(await service.isHealthy()).toBe(false);
	});

	it("is unhealthy when the database does not answer in time", async () => {
		vi.useFakeTimers();
		vi.mocked(healthRepository.ping).mockReturnValue(new Promise(() => {}));

		const result = service.isHealthy();
		await vi.advanceTimersByTimeAsync(HEALTH_CHECK_DATABASE_TIMEOUT_MS);

		expect(await result).toBe(false);
	});

	it("logs a failure once per outage, and the recovery once", async () => {
		vi.mocked(healthRepository.ping).mockRejectedValue(new Error("down"));
		await service.isHealthy();
		await service.isHealthy();
		await service.isHealthy();

		expect(console.error).toHaveBeenCalledTimes(1);

		vi.mocked(healthRepository.ping).mockResolvedValue();
		expect(await service.isHealthy()).toBe(true);
		await service.isHealthy();

		expect(console.info).toHaveBeenCalledTimes(1);
	});
});
