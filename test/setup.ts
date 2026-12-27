import { vi } from "vitest";

/**
 * Endpoints resolve services with `resolve(event, "xxxService")`, a Nitro
 * auto-import (`server/utils/resolve.ts`, LS Layerbase's `defineResolver`)
 * that reads the request's container from `event.context.layerbase.container`.
 * The endpoint tests hand in a stub event with a stub container at
 * `event.context.container`, so stand in for the resolver by reading that.
 */
vi.stubGlobal("resolve", (event: { context: { container: { resolve: (name: string) => unknown } } }, name: string) =>
	event.context.container.resolve(name),
);

/**
 * Nitro reads a route's `defineRouteMeta` at build time and removes the call,
 * so a test that imports the route file has to stand in for it. What it
 * declares is tested from the source (`test/openapi/`).
 */
vi.stubGlobal("defineRouteMeta", () => {});
