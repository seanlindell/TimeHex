import { registerServices } from "../container";

/**
 * Builds the app's container once, when the server starts, and gives each
 * request the same one (LS Layerbase's container plugin). Endpoints resolve
 * from it with `resolve(event, "xxxService")` (`server/utils/resolve.ts`).
 */
export default defineContainerPlugin(registerServices);
