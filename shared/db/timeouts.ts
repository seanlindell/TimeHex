// pg passes the connection timeout to a Node timer, and PostgreSQL represents
// the idle-in-transaction timeout as a signed 32-bit count of milliseconds.
function timeout(value: string | undefined, fallback: number): number {
	const milliseconds = Number(value);

	return Number.isInteger(milliseconds) && milliseconds > 0 && milliseconds <= 2_147_483_647
		? milliseconds
		: fallback;
}

export function connectionTimeoutMillis(): number {
	return timeout(process.env.TIMEHEX_DB_CONNECT_TIMEOUT_MS, 5_000);
}

export function idleInTransactionTimeoutMillis(): number {
	return timeout(process.env.TIMEHEX_DB_IDLE_TRANSACTION_TIMEOUT_MS, 60_000);
}
