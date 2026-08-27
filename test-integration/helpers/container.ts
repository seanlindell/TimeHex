import { getContainer, type AppContainer } from "~~/shared/injection/container";

/**
 * Resolves out of the same awilix container `server/plugins/01.container.ts`
 * hands to every request, so a test drives a service with exactly the
 * dependencies the endpoints give it — real repositories, real transaction
 * manager, real database.
 */
export function resolve<TName extends keyof AppContainer>(name: TName): AppContainer[TName] {
	return getContainer().resolve(name);
}
