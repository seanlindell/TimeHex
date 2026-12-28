defineRouteMeta({
	openAPI: {
		summary: "Get whether the server is ready",
		security: [],
		responses: {
			200: {
				description: "Ready",
				content: {
					"application/json": {
						schema: {
							$ref: "#/components/schemas/Health",
						},
					},
				},
			},
			503: {
				description: "Starting, or the database does not answer",
				content: {
					"application/json": {
						schema: {
							$ref: "#/components/schemas/Health",
						},
					},
				},
			},
		},
		$global: {
			components: {
				schemas: {
					Health: {
						type: "object",
						required: [
							"Status",
						],
						properties: {
							Status: {
								type: "string",
								enum: [
									"ok",
									"unavailable",
								],
							},
						},
					},
				},
			},
		},
	},
});

/**
 * How long the database gets to answer before the instance reports itself
 * unhealthy. Shorter than the Dockerfile's `HEALTHCHECK --timeout`, so a
 * database that hangs rather than refuses still gets a clean 503 instead of a
 * probe that Docker has to kill.
 */
const HEALTH_CHECK_DATABASE_TIMEOUT_MS = 3000;

/**
 * LS Layerbase's health probe: unhealthy until the boot-time migrations have
 * finished (`isMigrated()`, set by `server/plugins/00.migrate.ts`), then
 * healthy while the database answers a trivial query within the timeout. At
 * most one ping is outstanding at a time, so a hung database, or a burst of
 * probes on this public, unthrottled route, holds one pooled connection rather
 * than piling onto the pool every real request needs. The reason for a failure
 * goes to the server log once per change, never into the response.
 *
 * Built on the first request, so nothing reaches the container or the database
 * when the module loads.
 */
const isHealthy = createLazyHealthProbe(() => ({
	ping: () => resolve("healthRepository").ping(),
	timeoutMs: HEALTH_CHECK_DATABASE_TIMEOUT_MS,
}));

/**
 * Liveness and readiness probe for the Docker `HEALTHCHECK` and any external
 * monitor: 200 when the migrations have run and the database answers a trivial
 * query, 503 otherwise.
 *
 * Deliberately public and uninformative. It needs no authentication and
 * applies no rate limit (a probe must not spend a budget or be locked out by
 * one), so it answers with a fixed status word only: no version, no error
 * text, nothing about the database. The body stays `{ Status }` rather than
 * the layer's `defineHealthHandler` body (`{ ok }`), which monitors and
 * scripts already read.
 */
export default defineEventHandler(async (event) => {
	const healthy = await isHealthy();

	setResponseHeader(event, "Cache-Control", "no-store");
	setResponseStatus(event, healthy ? 200 : 503);

	return { Status: healthy ? "ok" : "unavailable" };
});
