import { EventEmitter } from "node:events";
import type { H3Event } from "h3";
import { describe, expect, it, vi } from "vitest";
import { MAX_IMPORTS_IN_FLIGHT, withImportSlot } from "~~/server/utils/importSlots";

const event = () => ({ node: { res: Object.assign(new EventEmitter(), { setHeader: vi.fn() }) } }) as unknown as H3Event;

// Each test uses its own account ids so a slot one test leaves held (it never
// does on purpose) cannot shadow another's.
let nextUser = 1000;
const users = (count: number) => Array.from({ length: count }, () => nextUser++);

describe("import slots", () => {
    it("refuses an import past the in-flight limit with a retryable 503, and frees a slot when one finishes", async () => {
        let finish!: () => void;
        const held = new Promise<void>((done) => { finish = done; });
        const running = users(MAX_IMPORTS_IN_FLIGHT).map((user) => withImportSlot(event(), user, () => held));
        const work = vi.fn(async () => "ran");
        const [other] = users(1);
        await expect(withImportSlot(event(), other!, work)).rejects.toMatchObject({ statusCode: 503 });
        expect(work).not.toHaveBeenCalled();
        finish();
        await Promise.all(running);
        expect(await withImportSlot(event(), other!, work)).toBe("ran");
    });

    // #286 (SEC-16): one account posting back to back must not hold every
    // slot and keep everyone else's imports at 503.
    it("lets one account hold one slot, refusing its second import with a 409 and leaving the other slot free", async () => {
        const [user, other] = users(2);
        let finish!: () => void;
        const held = new Promise<void>((done) => { finish = done; });
        const first = withImportSlot(event(), user!, () => held);
        const refused = event();
        await expect(withImportSlot(refused, user!, async () => "ran")).rejects.toMatchObject({ statusCode: 409 });
        expect(refused.node.res.setHeader).toHaveBeenCalledWith("Retry-After", 30);
        expect(await withImportSlot(event(), other!, async () => "ran")).toBe("ran");
        finish();
        await first;
        expect(await withImportSlot(event(), user!, async () => "ran")).toBe("ran");
    });

    // #286 (SEC-16): a disconnect does not stop a parse or commit already
    // under way, so it must not hand the slot to another import either.
    it("keeps the slot when the connection closes, until the import settles", async () => {
        const accounts = users(MAX_IMPORTS_IN_FLIGHT);
        const events = accounts.map(() => event());
        let finish!: () => void;
        const held = new Promise<void>((done) => { finish = done; });
        const running = accounts.map((user, i) => withImportSlot(events[i]!, user, () => held));
        for (const e of events) e.node.res.emit("close");
        const [other] = users(1);
        await expect(withImportSlot(event(), other!, async () => "ran")).rejects.toMatchObject({ statusCode: 503 });
        await expect(withImportSlot(event(), accounts[0]!, async () => "ran")).rejects.toMatchObject({ statusCode: 409 });
        finish();
        await Promise.all(running);
        expect(await withImportSlot(event(), other!, async () => "ran")).toBe("ran");
    });

    it("frees the slot when the import fails", async () => {
        const [user] = users(1);
        for (let i = 0; i <= MAX_IMPORTS_IN_FLIGHT; i++) await expect(withImportSlot(event(), user!, async () => { throw new Error("failed"); })).rejects.toThrow("failed");
        expect(await withImportSlot(event(), user!, async () => "ran")).toBe("ran");
    });
});
