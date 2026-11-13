import { buildContainer } from "ls-layerbase/server/utils/container";
import type { AwilixContainer } from "awilix";
import { registerServices, type AppContainer } from "~~/server/container";

let container: AwilixContainer<AppContainer> | null = null;

/**
 * The container built from the same registrations `server/plugins/01.container.ts`
 * hands to every request (`registerServices`, through LS Layerbase's
 * `buildContainer`), once per run, so a test drives a service with exactly the
 * dependencies the endpoints give it — real repositories, real transaction
 * manager, real database.
 */
export function getContainer(): AwilixContainer<AppContainer> {
	container ??= buildContainer(registerServices);
	return container;
}

export function resolve<TName extends keyof AppContainer>(name: TName): AppContainer[TName] {
	return getContainer().resolve(name);
}
