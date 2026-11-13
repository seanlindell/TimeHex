import { vi } from "vitest";

/**
 * Endpoints resolve services with `resolve(event, "xxxService")`, a Nitro
 * auto-import (`server/utils/resolve.ts`, LS Layerbase's `defineResolver`)
 * that reads the request's container from `event.context.container`. The
 * endpoint tests hand in an event whose container is a stub, so stand in for
 * the resolver the same way: from the event's container, or not at all.
 */
vi.stubGlobal("resolve", (event: { context: { container: { resolve: (name: string) => unknown } } }, name: string) =>
	event.context.container.resolve(name),
);
