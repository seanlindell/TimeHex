import { beforeEach, describe, expect, it, vi } from "vitest";
import type { H3Event } from "h3";
import type { UserSession } from "#auth-utils";
import { getSessionStanding, initPageSessionStandingCache } from "~/utils/authorizeRequest";

const getAccountAccess = vi.fn();
vi.stubGlobal("resolve", () => ({ getAccountAccess }));

function makeEvent(method: string, outerContext?: Record<string, unknown>): H3Event {
	const context: Record<string, unknown> = {};
	return {
		method,
		context,
		node: { req: outerContext ? { __unenv__: outerContext } : {} },
	} as unknown as H3Event;
}

const session = (id: number, sessionVersion = 0): UserSession => ({
	id: "sess",
	user: { id, username: "u", email: "u@example.com", emailVerified: true },
	sessionVersion,
});

describe("page-scoped session standing memo", () => {
	beforeEach(() => {
		getAccountAccess.mockReset();
		getAccountAccess.mockResolvedValue({ Exists: true, SessionVersion: 1, SuspendedUntil: null });
	});

	it("reuses one account-access read across internal GET sub-requests of the same page load", async () => {
		const pageEvent = makeEvent("GET");
		initPageSessionStandingCache(pageEvent);

		const subA = makeEvent("GET", pageEvent.context);
		const subB = makeEvent("GET", pageEvent.context);

		const [a, b] = await Promise.all([
			getSessionStanding(subA, session(7, 1)),
			getSessionStanding(subB, session(7, 1)),
		]);

		expect(a).toEqual({ Current: true, SuspendedUntil: null });
		expect(b).toEqual({ Current: true, SuspendedUntil: null });
		expect(getAccountAccess).toHaveBeenCalledTimes(1);
	});

	it("does not share state between two separate page requests (revocation takes effect on the next load)", async () => {
		const firstPage = makeEvent("GET");
		initPageSessionStandingCache(firstPage);
		expect(await getSessionStanding(makeEvent("GET", firstPage.context), session(7, 1))).toEqual({
			Current: true,
			SuspendedUntil: null,
		});

		// Password reset bumps session_version before the next request.
		getAccountAccess.mockResolvedValue({ Exists: true, SessionVersion: 2, SuspendedUntil: null });

		const secondPage = makeEvent("GET");
		initPageSessionStandingCache(secondPage);
		expect(await getSessionStanding(makeEvent("GET", secondPage.context), session(7, 1))).toEqual({
			Current: false,
			Code: "session_revoked",
		});
		expect(getAccountAccess).toHaveBeenCalledTimes(2);
	});

	it("never uses or initializes the memo for mutating HTTP methods", async () => {
		const pageEvent = makeEvent("GET");
		initPageSessionStandingCache(pageEvent);
		await getSessionStanding(makeEvent("GET", pageEvent.context), session(7, 1));

		const postEvent = makeEvent("POST", pageEvent.context);
		await getSessionStanding(postEvent, session(7, 1));

		expect(getAccountAccess).toHaveBeenCalledTimes(2);
	});

	it("evicts a rejected lookup so transient database errors are not sticky", async () => {
		const pageEvent = makeEvent("GET");
		initPageSessionStandingCache(pageEvent);

		getAccountAccess.mockRejectedValueOnce(new Error("transient"));
		await expect(getSessionStanding(makeEvent("GET", pageEvent.context), session(7, 1))).rejects.toThrow("transient");

		const recovered = await getSessionStanding(makeEvent("GET", pageEvent.context), session(7, 1));
		expect(recovered).toEqual({ Current: true, SuspendedUntil: null });
		expect(getAccountAccess).toHaveBeenCalledTimes(2);
	});
});
