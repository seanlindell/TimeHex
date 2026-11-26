import { EventEmitter } from "node:events";
import type { H3Event } from "h3";
import { describe, expect, it, vi } from "vitest";
import { MAX_IMPORTS_IN_FLIGHT, withImportSlot } from "~~/server/utils/importSlots";

const event = () => ({ node: { res: Object.assign(new EventEmitter(), { setHeader: vi.fn() }) } }) as unknown as H3Event;

describe("import slots", () => {
    it("refuses an import past the in-flight limit with a retryable 503, and frees a slot when one finishes", async () => {
        let finish!: () => void;
        const held = new Promise<void>((done) => { finish = done; });
        const running = Array.from({ length: MAX_IMPORTS_IN_FLIGHT }, () => withImportSlot(event(), () => held));
        const work = vi.fn(async () => "ran");
        await expect(withImportSlot(event(), work)).rejects.toMatchObject({ statusCode: 503 });
        expect(work).not.toHaveBeenCalled();
        finish();
        await Promise.all(running);
        expect(await withImportSlot(event(), work)).toBe("ran");
    });
    it("frees the slot when the connection closes, even if the import never settles", async () => {
        const stuck = Array.from({ length: MAX_IMPORTS_IN_FLIGHT }, () => event());
        for (const e of stuck) void withImportSlot(e, () => new Promise<never>(() => {}));
        await expect(withImportSlot(event(), async () => "ran")).rejects.toMatchObject({ statusCode: 503 });
        for (const e of stuck) e.node.res.emit("close");
        expect(await withImportSlot(event(), async () => "ran")).toBe("ran");
        // A second close, or the import settling later, gives nothing back twice.
        for (const e of stuck) e.node.res.emit("close");
        let finish!: () => void;
        const done = new Promise<void>((resolve) => { finish = resolve; });
        const held = Array.from({ length: MAX_IMPORTS_IN_FLIGHT }, () => withImportSlot(event(), () => done));
        await expect(withImportSlot(event(), async () => "ran")).rejects.toMatchObject({ statusCode: 503 });
        finish();
        await Promise.all(held);
    });
    it("frees the slot when the import fails", async () => {
        for (let i = 0; i <= MAX_IMPORTS_IN_FLIGHT; i++) await expect(withImportSlot(event(), async () => { throw new Error("failed"); })).rejects.toThrow("failed");
        expect(await withImportSlot(event(), async () => "ran")).toBe("ran");
    });
});
