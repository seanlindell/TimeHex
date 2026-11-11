/**
 * Liveness and readiness probe for the Docker `HEALTHCHECK` and any external
 * monitor: 200 when the migrations have run and the database answers a trivial
 * query, 503 otherwise.
 *
 * Deliberately public and uninformative. It needs no authentication and
 * applies no rate limit (a probe must not spend a budget or be locked out by
 * one), so it answers with a fixed status word only: no version, no error
 * text, nothing about the database.
 */
export default defineEventHandler(async (event) => {
	const healthService = event.context.container.resolve("healthService");

	const healthy = await healthService.isHealthy();

	setResponseHeader(event, "Cache-Control", "no-store");
	setResponseStatus(event, healthy ? 200 : 503);

	return { Status: healthy ? "ok" : "unavailable" };
});
