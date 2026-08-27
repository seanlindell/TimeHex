import { describe, it, expect } from "vitest";
import { sql } from "drizzle-orm";
import { getContainer, type AppContainer } from "~~/shared/injection/container";
import { countRows, warmConnectionPool } from "./helpers/database";
import { resolve } from "./helpers/container";
import { createBucket, createUser } from "./helpers/factories";

/**
 * The wiring every endpoint depends on: the container it resolves services out
 * of, and the transaction manager those services commit through.
 *
 * `server/plugins/01.container.ts` attaches this exact container to each
 * request, so a registration that cannot be constructed is a 500 on the first
 * request that needs it — with nothing in the unit suite to catch it, because
 * the unit suite builds its services by hand.
 */
describe("container", () => {
	it("constructs every registration, with its real dependencies", async () => {
		const container = getContainer();
		const names = Object.keys(container.registrations) as (keyof AppContainer)[];

		expect(names.length).toBeGreaterThan(0);

		const failures = names.filter((name) => {
			try {
				return container.resolve(name) == null;
			} catch {
				return true;
			}
		});

		expect(failures).toEqual([]);
	});

	it("hands out one instance of each, as the registrations ask", async () => {
		const container = getContainer();

		expect(container.resolve("entryService")).toBe(container.resolve("entryService"));
		expect(container.resolve("entryRepository")).toBe(container.resolve("entryRepository"));
	});

	it("gives a resolved service a repository that really reaches the database", async () => {
		const user = await createUser();
		await createBucket(user.id, { name: "Wired", code: "WIR" });

		const buckets = await resolve("bucketService").getActiveBuckets(user.id);

		expect(buckets.map((bucket) => bucket.Code)).toEqual(["WIR"]);
	});
});

describe("TransactionManager", () => {
	const transactionManager = resolve("transactionManager");
	const bucketRepository = resolve("bucketRepository");
	const tagRepository = resolve("tagRepository");

	async function bucketCount(userId: number): Promise<number> {
		return await countRows(sql`SELECT COUNT(*) AS count FROM time_buckets WHERE user_id = ${userId}`);
	}

	it("commits every write in the callback together", async () => {
		const user = await createUser();

		await transactionManager.run(async () => {
			await bucketRepository.createBucket({ name: "one", code: "ONE", color: "#111111", user_id: user.id });
			await bucketRepository.createBucket({ name: "two", code: "TWO", color: "#222222", user_id: user.id });
		});

		expect(await bucketCount(user.id)).toBe(2);
	});

	it("undoes the writes already made when the callback throws", async () => {
		const user = await createUser();

		await expect(
			transactionManager.run(async () => {
				await bucketRepository.createBucket({ name: "kept?", code: "K", color: "#111111", user_id: user.id });
				throw new Error("changed my mind");
			}),
		).rejects.toThrow("changed my mind");

		expect(await bucketCount(user.id)).toBe(0);
	});

	it("keeps a nested run inside the same transaction, so the outer rollback takes it too", async () => {
		// `runInTransaction` reuses an open transaction rather than nesting a
		// savepoint, which means an inner unit of work has no independent fate:
		// if the outer one rolls back, so does the inner one.
		const user = await createUser();

		await expect(
			transactionManager.run(async () => {
				const inner = await transactionManager.run(async () => {
					await bucketRepository.createBucket({ name: "inner", code: "IN", color: "#111111", user_id: user.id });
					return "inner result";
				});

				expect(inner).toBe("inner result");
				throw new Error("outer failed");
			}),
		).rejects.toThrow("outer failed");

		expect(await bucketCount(user.id)).toBe(0);
	});

	it("returns whatever the callback returns", async () => {
		expect(await transactionManager.run(async () => 42)).toBe(42);
	});

	it("hides its writes from other connections until it commits", async () => {
		// Real isolation, not a mock's idea of it: the reads below run on a
		// second pooled connection while the transaction still holds the first.
		const user = await createUser();
		await warmConnectionPool();

		let openTheGate: () => void = () => undefined;
		const gate = new Promise<void>((gateOpened) => {
			openTheGate = gateOpened;
		});

		const transaction = transactionManager.run(async () => {
			await bucketRepository.createBucket({ name: "pending", code: "PEN", color: "#111111", user_id: user.id });
			await gate;
		});

		const duringTransaction = await bucketCount(user.id);

		openTheGate();
		await transaction;

		expect(duringTransaction).toBe(0);
		expect(await bucketCount(user.id)).toBe(1);
	});

	it("rolls back a write in one repository when a later one violates a constraint", async () => {
		// The failure mode the transaction exists for: two repositories, one
		// unit of work, and a foreign key that rejects the second write.
		const user = await createUser();

		await expect(
			transactionManager.run(async () => {
				await bucketRepository.createBucket({ name: "orphan", code: "ORP", color: "#111111", user_id: user.id });
				await tagRepository.createEntryTags(2_000_000_000, [2_000_000_001]);
			}),
		).rejects.toThrow();

		expect(await bucketCount(user.id)).toBe(0);
	});
});
