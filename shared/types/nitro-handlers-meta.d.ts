// Nitro generates this virtual module at build time when
// `nitro.experimental.openAPI` is on, and ships no declaration for it.
declare module "#nitro-internal-virtual/server-handlers-meta" {
	import type { HandlerMetaEntry } from "~~/shared/types/openApi";

	export const handlersMeta: HandlerMetaEntry[];
}
