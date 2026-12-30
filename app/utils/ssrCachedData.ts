import type { NuxtApp } from "#app";

/**
 * Serves SSR payload data during initial setup on both the server and client
 * hydration, while returning `undefined` for every later client read
 * (navigations, refreshes, and logout → login as another account).
 *
 * Nuxt's default `getCachedData` only reads `payload.data` while hydrating,
 * never on `import.meta.server`, so a second component setting up after an
 * earlier `await` boundary finished would otherwise re-fetch the same key
 * during one SSR render.
 */
export function getInitialSsrCachedData<T>(
	key: string,
	nuxtApp: NuxtApp,
	ctx: { cause: string },
): T | undefined {
	if (ctx.cause !== "initial") return undefined;
	if (!import.meta.server && !nuxtApp.isHydrating) return undefined;
	return Object.hasOwn(nuxtApp.payload.data, key) ? nuxtApp.payload.data[key] as T : undefined;
}
