import { EventEmitter } from "node:events";
import type { H3Event } from "h3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readImportInput } from "~~/server/utils/readImportInput";

const { readRawBody } = vi.hoisted(() => ({ readRawBody: vi.fn() }));
vi.mock("h3", async (original) => ({ ...await original<typeof import("h3")>(), readRawBody }));

const consume = vi.fn();
function event(headers: Record<string, string> = { "content-type": "application/json" }): H3Event {
    const req = Object.assign(new EventEmitter(), { headers, complete: false, destroyed: false });
    return { headers: new Headers(headers), node: { req, res: { setHeader: vi.fn() } }, context: { container: { resolve: () => ({ consume }) } } } as unknown as H3Event;
}
beforeEach(() => {
    consume.mockReset().mockResolvedValue({ Allowed: true });
    readRawBody.mockReset();
    vi.stubGlobal("getClientIp", () => "127.0.0.1");
});
describe("import request boundaries", () => {
    it("reads the JSON body after rate limiting", async () => {
        readRawBody.mockImplementation(async () => {
            expect(consume).toHaveBeenCalledWith("dataImport", "123", "127.0.0.1");
            return '{"Csv":"test"}';
        });
        expect(await readImportInput(event(), 123)).toEqual({ Csv: "test" });
    });
    it("rejects invalid JSON, an empty body and non-JSON", async () => {
        readRawBody.mockResolvedValueOnce("{oops");
        await expect(readImportInput(event(), 1)).rejects.toMatchObject({ statusCode: 400 });
        readRawBody.mockResolvedValueOnce(undefined);
        await expect(readImportInput(event(), 1)).rejects.toMatchObject({ statusCode: 400 });
        await expect(readImportInput(event({ "content-type": "text/csv" }), 1)).rejects.toMatchObject({ statusCode: 415 });
        await expect(readImportInput(event({ "content-type": "application/json-patch+json" }), 1)).rejects.toMatchObject({ statusCode: 415 });
    });
    it("accepts JSON in any case, with parameters", async () => {
        readRawBody.mockResolvedValue("{}");
        expect(await readImportInput(event({ "content-type": "Application/JSON; charset=utf-8" }), 1)).toEqual({});
    });
    it("rejects exhausted import budgets before reading the body", async () => {
        consume.mockResolvedValue({ Allowed: false, RetryAfterSeconds: 60 });
        await expect(readImportInput(event(), 1)).rejects.toMatchObject({ statusCode: 429 });
        expect(readRawBody).not.toHaveBeenCalled();
    });
    // #286 (SEC-16): the import slot is held until the work settles, so a
    // body read must not outlive the connection it is reading from.
    it("fails the body read when the connection closes before the body arrives", async () => {
        readRawBody.mockReturnValue(new Promise(() => {}));
        const e = event();
        const reading = readImportInput(e, 1);
        await vi.waitFor(() => expect(readRawBody).toHaveBeenCalled());
        e.node.req.emit("close");
        await expect(reading).rejects.toMatchObject({ statusCode: 400 });
        expect(e.node.req.listenerCount("close")).toBe(0);
    });
    it("refuses a request whose connection is already gone", async () => {
        const e = event();
        Object.assign(e.node.req, { destroyed: true });
        await expect(readImportInput(e, 1)).rejects.toMatchObject({ statusCode: 400 });
        expect(readRawBody).not.toHaveBeenCalled();
    });
});
