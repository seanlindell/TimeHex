import { expect, it, vi } from "vitest";
import { db } from "~~/shared/db";
import { resolve } from "../helpers/container";
import { createUser } from "../helpers/factories";
import { openSeparateConnection } from "../helpers/database";

it("leaves pool capacity for other accounts while a cache lock is held elsewhere", async () => {
	const { id } = await createUser();
	const other = await createUser();
	const cache = resolve("dayCacheService");
	const blocker = await openSeparateConnection();
	const reads: Promise<number>[] = [];
	try {
		await blocker.query("BEGIN");
		await blocker.query("SELECT pg_advisory_xact_lock(1145133394, $1)", [id]);
		// The pool is already configured. A queued caller must not start a
		// second connection deadline while waiting for its account's turn.
		vi.stubEnv("TIMEHEX_DB_CONNECT_TIMEOUT_MS", "1");
		for (let i = 0; i < 12; i++) {
			reads.push(cache.read(id, async () => i));
		}

		await vi.waitFor(async () => {
			const locks = await blocker.query(
				"SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND classid = 1145133394 AND objid = $1 AND NOT granted",
				[id],
			);
			expect(Number(locks.rows[0].count)).toBe(2);
		}, { timeout: 10_000 });
		expect(db.$client.waitingCount).toBe(0);
		await resolve("healthRepository").ping();
		expect(await cache.read(other.id, async () => true)).toBe(true);
	} finally {
		vi.unstubAllEnvs();
		await blocker.end();
		await Promise.allSettled(reads);
	}
	expect(await Promise.all(reads)).toEqual(Array.from({ length: 12 }, (_, i) => i));
});

it("reuses a nested transaction and passes its slot on after rollback", async () => {
	const { id } = await createUser();
	const cache = resolve("dayCacheService");
	let resume!: () => void;
	const gate = new Promise<void>((done) => { resume = done; });
	const first = cache.read(id, async () => {
		await gate;
		await cache.read(id, async () => true);
		throw new Error("rollback");
	});
	const failure = expect(first).rejects.toThrow("rollback");
	const second = cache.read(id, async () => 2);
	const third = cache.read(id, async () => 3);
	resume();
	await failure;
	expect(await Promise.all([second, third])).toEqual([2, 3]);
});
