import { beforeEach, describe, expect, it, vi } from "vitest";
import { runInTransaction } from "~~/shared/db";

const { transaction } = vi.hoisted(() => ({
	transaction: vi.fn(),
}));

vi.mock("drizzle-orm/node-postgres", () => ({
	drizzle: vi.fn(() => ({ transaction })),
}));

describe("runInTransaction", () => {
	beforeEach(() => {
		transaction.mockReset();
		transaction.mockImplementation(
			async (work: (transactionExecutor: object) => Promise<unknown>) =>
				await work({}),
		);
	});

	it("passes the supported isolation level to the Drizzle transaction", async () => {
		const work = vi.fn().mockResolvedValue("result");
		const config = { isolationLevel: "repeatable read" as const };

		await expect(runInTransaction(work, config)).resolves.toBe("result");

		expect(transaction).toHaveBeenCalledWith(expect.any(Function), config);
	});
});
