import { describe, it, expect, beforeEach, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { UserIdentityConflictError } from "~~/app/utils/server/repositories/interfaces/IUserRepository";

let capturedWhere: SQL | undefined;
let updateError: unknown;

vi.mock("~~/shared/db", () => ({
	getDb: () => ({
		insert: () => ({
			values: () => ({
				returning: async () => {
					if (updateError != null) throw updateError;
					return [{ id: 7 }];
				},
			}),
		}),
		update: () => ({
			set: () => ({
				where: (condition: SQL) => {
					capturedWhere = condition;
					return {
						returning: async () => {
							if (updateError != null) throw updateError;
							return [{ id: 7 }];
						},
					};
				},
			}),
		}),
	}),
}));

const { UserRepository } = await import("~~/app/utils/server/repositories/UserRepository");

function capturedSql(): string {
	expect(capturedWhere).toBeDefined();
	return new PgDialect().sqlToQuery(capturedWhere!).sql;
}

describe("UserRepository provider claims", () => {
	let repository: InstanceType<typeof UserRepository>;

	beforeEach(() => {
		capturedWhere = undefined;
		updateError = null;
		repository = new UserRepository();
	});

	it("claims Google only when the user does not already have a Google identity", async () => {
		expect(await repository.tryClaimGoogleId(7, "g-1")).toBe(true);

		const sql = capturedSql();
		expect(sql).toContain(`"id" = `);
		expect(sql).toContain(`"google_id" is null`);
	});

	it("claims Apple only when the user does not already have an Apple identity", async () => {
		expect(await repository.tryClaimAppleId(7, "a-1")).toBe(true);

		expect(capturedSql()).toContain(`"apple_id" is null`);
	});

	it("reports a uniqueness race as a controlled failed claim", async () => {
		updateError = { code: "23505" };

		expect(await repository.tryClaimGoogleId(7, "g-1")).toBe(false);
	});

	it("translates a concurrent create uniqueness race for the service layer", async () => {
		updateError = { cause: { code: "23505" } };

		await expect(repository.createUser({
			username: "Sean",
			email: "sean@example.com",
			email_verified: true,
			google_id: "g-1",
		})).rejects.toBeInstanceOf(UserIdentityConflictError);
	});

	it("does not hide unexpected database errors", async () => {
		updateError = new Error("database unavailable");

		await expect(repository.tryClaimAppleId(7, "a-1")).rejects.toThrow("database unavailable");
	});
});
