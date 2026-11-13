import { describe, it, expect } from "vitest";
import { HealthRepository } from "~~/app/utils/server/repositories/HealthRepository";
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

describe("healthRepository in the container", () => {
	it("is resolvable from the container the health route uses", () => {
		expect(resolve("healthRepository")).toBeInstanceOf(HealthRepository);
	});
});
