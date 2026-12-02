import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { db } from "~~/shared/db";
import { openSeparateConnection } from "./helpers/database";

it("reconnects after PostgreSQL drops an idle pooled connection", async () => {
	const pool = db.$client;
	expect(pool.listenerCount("error")).toBeGreaterThanOrEqual(1);

	const client = await pool.connect();
	let backendPid: number;
	try {
		const { rows } = await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
		backendPid = rows[0]!.pid;
	} finally {
		client.release();
	}

	const admin = await openSeparateConnection();
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const dropped = once(pool, "error", { signal: AbortSignal.timeout(5000) });
		const [{ rows }] = await Promise.all([
			admin.query<{ terminated: boolean }>("SELECT pg_terminate_backend($1) AS terminated", [backendPid]),
			dropped,
		]);
		expect(rows[0]?.terminated).toBe(true);
		const next = await pool.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
		expect(next.rows[0]?.pid).not.toBe(backendPid);
		expect(log).toHaveBeenCalledWith({
			name: "DatabaseError",
			message: "Idle database connection failed",
			code: "57P01",
			requestId: null,
		});
	} finally {
		await admin.end();
		log.mockRestore();
	}
});

it("handles a PostgreSQL idle-transaction timeout on a checked-out client", async () => {
	const pool = db.$client;
	const client = await pool.connect();
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		// Check our listener is present before the test adds its own subscriber.
		expect(client.listenerCount("error")).toBeGreaterThanOrEqual(1);
		const timedOut = once(client, "error", { signal: AbortSignal.timeout(5000) });
		await Promise.all([
			client.query("BEGIN; SET LOCAL idle_in_transaction_session_timeout = '250ms'"),
			timedOut,
		]);
		expect(log).toHaveBeenCalledWith({
			name: "DatabaseError",
			message: "Checked-out database connection failed",
			code: "25P03",
			requestId: null,
		});
	} finally {
		client.release();
		log.mockRestore();
	}

	await expect(pool.query("SELECT 1")).resolves.toMatchObject({ rowCount: 1 });
});
