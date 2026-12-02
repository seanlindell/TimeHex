import { afterEach, expect, it, vi } from "vitest";
import { db } from "~~/shared/db";
import { connectionTimeoutMillis, idleInTransactionTimeoutMillis } from "~~/shared/db/timeouts";

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

it("handles idle pool errors without passing credentials to the logger", () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const pool = db.$client;
	const error = Object.assign(new Error("Connection terminated"), { code: "ECONNRESET" });

	expect(pool.listenerCount("error")).toBeGreaterThanOrEqual(1);
	expect(pool.emit("error", error, { connectionParameters: { password: "fake-db-password" } })).toBe(true);
	expect(log.mock.calls).toEqual([[{
		name: "Error",
		message: "Idle database connection failed",
		code: "ECONNRESET",
		requestId: null,
	}]]);
});

it("bounds both pool connection waits and idle transactions", () => {
	expect(db.$client.options.connectionTimeoutMillis).toBe(connectionTimeoutMillis());
	expect(db.$client.options.idle_in_transaction_session_timeout).toBe(idleInTransactionTimeoutMillis());
	expect(connectionTimeoutMillis()).toBeGreaterThan(0);
	expect(idleInTransactionTimeoutMillis()).toBeGreaterThan(0);
});

it("accepts millisecond overrides and falls back for invalid values", () => {
	vi.stubEnv("TIMEHEX_DB_CONNECT_TIMEOUT_MS", "1234");
	vi.stubEnv("TIMEHEX_DB_IDLE_TRANSACTION_TIMEOUT_MS", "2345");
	expect(connectionTimeoutMillis()).toBe(1234);
	expect(idleInTransactionTimeoutMillis()).toBe(2345);

	vi.stubEnv("TIMEHEX_DB_CONNECT_TIMEOUT_MS", "1.5");
	vi.stubEnv("TIMEHEX_DB_IDLE_TRANSACTION_TIMEOUT_MS", "0");
	expect(connectionTimeoutMillis()).toBe(5000);
	expect(idleInTransactionTimeoutMillis()).toBe(60000);
});
