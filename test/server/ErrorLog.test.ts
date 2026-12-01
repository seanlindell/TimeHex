import { inspect } from "node:util";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { createError } from "h3";
import pg from "pg";
import { afterEach, expect, it, vi } from "vitest";
import { logServerError } from "~~/shared/server/errorLog";

afterEach(() => vi.restoreAllMocks());

it("logs the class and SQLSTATE without a query parameter, row value or driver metadata", () => {
	const log = vi.spyOn(console, "error").mockImplementation(() => {});
	const email = "person@example.test";
	const driverError = Object.assign(new pg.DatabaseError(`invalid input syntax for type integer: "${email}"`, 0, "error"), {
		code: "22P02",
		detail: "Failing row contains (fake-password-hash)",
		client: { connectionParameters: { password: "fake-db-password" } },
	});
	const error = createError(new DrizzleQueryError("select $1::integer", [email], driverError));
	const event = { context: {} };

	logServerError("HTTP request failed", error, event);
	logServerError("HTTP request failed", error, event);

	expect(log).toHaveBeenCalledWith({
		name: "DatabaseError",
		message: "HTTP request failed",
		code: "22P02",
		requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
	});
	expect(log.mock.calls[0]).toEqual(log.mock.calls[1]);
	const output = inspect(log.mock.calls);
	for (const privateValue of [email, "fake-password-hash", "fake-db-password", "select $1"]) {
		expect(output).not.toContain(privateValue);
	}
});

it.each(["ERR_JWS_SIGNATURE_VERIFICATION_FAILED", "CERT_HAS_EXPIRED", "DEPTH_ZERO_SELF_SIGNED_CERT"])(
	"preserves the symbolic error code %s",
	(code) => {
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		logServerError("Client operation failed", Object.assign(new Error("private detail"), { code }));
		expect(log).toHaveBeenCalledWith({
			name: "Error",
			message: "Client operation failed",
			code,
			requestId: null,
		});
	},
);
