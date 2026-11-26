import { Readable } from "node:stream";
import type { H3Event } from "h3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readImportInput } from "~~/server/utils/readImportInput";
const consume = vi.fn();
function event(body: string[], headers: Record<string, string> = { 'content-type': 'application/json' }): H3Event {
    return { headers: new Headers(headers), node: { req: Object.assign(Readable.from(body.map(s => Buffer.from(s))), { headers }), res: { setHeader: vi.fn() } }, context: { container: { resolve: () => ({ consume }) } } } as unknown as H3Event;
}
beforeEach(() => {
    consume.mockResolvedValue({ Allowed: true });
    vi.stubGlobal('getClientIp', () => '127.0.0.1');
});
describe('import request boundaries', () => {
    it('reads a chunked JSON body after rate limiting', async () => {
        expect(await readImportInput(event(['{"Csv":', '"test"}']), 123)).toEqual({ Csv: 'test' });
        expect(consume).toHaveBeenCalledWith('dataImport', '123', '127.0.0.1');
    });
    it('rejects invalid JSON, non-JSON, oversized declared and actual bytes', async () => {
        await expect(readImportInput(event(['{oops']), 1)).rejects.toMatchObject({ statusCode: 400 });
        await expect(readImportInput(event(['a'], { 'content-type': 'text/csv' }), 1)).rejects.toMatchObject({ statusCode: 415 });
        await expect(readImportInput(event([], { 'content-type': 'application/json', 'content-length': String(33 * 1024 * 1024) }), 1)).rejects.toMatchObject({ statusCode: 413 });
        await expect(readImportInput(event(['a'.repeat(17 * 1024 * 1024), 'b'.repeat(16 * 1024 * 1024)]), 1)).rejects.toMatchObject({ statusCode: 413 });
    });
    it('rejects exhausted import budgets before parsing', async () => {
        consume.mockResolvedValue({ Allowed: false, RetryAfterSeconds: 60 });
        await expect(readImportInput(event(['invalid']), 1)).rejects.toMatchObject({ statusCode: 429 });
    });
});
