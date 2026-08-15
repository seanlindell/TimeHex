import { beforeEach, describe, expect, it, vi } from "vitest";
import { TransactionManager } from "~~/app/utils/server/TransactionManager";

const { runInTransaction } = vi.hoisted(() => ({
	runInTransaction: vi.fn(),
}));

vi.mock("~~/shared/db", () => ({ runInTransaction }));

describe("TransactionManager", () => {
	beforeEach(() => {
		runInTransaction.mockReset();
		runInTransaction.mockImplementation(
			async (work: () => Promise<unknown>) => await work(),
		);
	});

	it("forwards an optional isolation-level configuration", async () => {
		const manager = new TransactionManager();
		const work = vi.fn().mockResolvedValue("result");
		const config = { isolationLevel: "repeatable read" as const };

		await expect(manager.run(work, config)).resolves.toBe("result");

		expect(runInTransaction).toHaveBeenCalledWith(work, config);
	});
});
