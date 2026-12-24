// Nitro's build-time list of every handler with the `defineRouteMeta` object
// it extracted from that file (`nitro.experimental.openAPI` in nuxt.config.ts).
// It is the same module Nitro's own dev-only `/_openapi.json` reads; this route
// serves the public subset of it, in production too.
import { handlersMeta } from "#nitro-internal-virtual/server-handlers-meta";
import type { OpenApiDocument } from "~~/shared/types/openApi";
import { getAppBaseUrl } from "~~/server/utils/appBaseUrl";
import { openApiServerUrl } from "~~/shared/utils/appUrl";

/** The handler list is fixed at build time, so the base document is built once. */
let spec: OpenApiDocument | undefined;

export default defineEventHandler((event): OpenApiDocument => {
	spec ??= buildPublicApiSpec(handlersMeta);
	const serverUrl = openApiServerUrl(getAppBaseUrl(event));
	return serverUrl == null ? spec : { ...spec, servers: [{ url: serverUrl }] };
});
