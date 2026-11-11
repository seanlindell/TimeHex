import { describe, it, expect } from "vitest";
import { HealthRepository } from "~~/app/utils/server/repositories/HealthRepository";
import { HealthService } from "~~/app/utils/server/services/HealthService";
import { resolve } from "../helpers/container";

/**
 * The health probe's one query, against a real server. The "database is gone"
 * half is covered by the unit suite and by stopping PostgreSQL under the
 * Docker image; here the question is only whether the query PostgreSQL gets is
 * one it answers.
 */
describe("HealthRepository.ping", () => {
	it("resolves when the database answers", async () => {
		await expect(new HealthRepository().ping()).resolves.toBeUndefined();
	});
});

describe("HealthService against the real database", () => {
	it("reports healthy once the migrations are applied", async () => {
		// The migrations ran in globalSetup, a different process, so this
		// worker's flag is unset; stand in for the boot plugin having finished.
		const repository = new HealthRepository();
		repository.haveMigrationsBeenApplied = () => true;

		expect(await new HealthService({ healthRepository: repository }).isHealthy()).toBe(true);
	});

	it("is resolvable from the container the endpoint uses", () => {
		expect(resolve("healthService")).toBeInstanceOf(HealthService);
	});
});
