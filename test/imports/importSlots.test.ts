import type { H3Event } from "h3";
import { describe, expect, it, vi } from "vitest";
import { MAX_IMPORTS_IN_FLIGHT, withImportSlot } from "~~/server/utils/importSlots";

const event = () => ({ node: { res: { setHeader: vi.fn() } } }) as unknown as H3Event;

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
    it("frees the slot when the import fails", async () => {
        for (let i = 0; i <= MAX_IMPORTS_IN_FLIGHT; i++) await expect(withImportSlot(event(), async () => { throw new Error("failed"); })).rejects.toThrow("failed");
        expect(await withImportSlot(event(), async () => "ran")).toBe("ran");
    });
});
