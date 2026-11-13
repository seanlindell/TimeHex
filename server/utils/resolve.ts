import type { AppContainer } from "../container";

/**
 * Resolves a registration from the app's container, typed by `AppContainer`:
 * `resolve(event, "bucketService")` from the request's container, or
 * `resolve("bucketService")` from the root one, outside a request.
 */
export const resolve = defineResolver<AppContainer>();
