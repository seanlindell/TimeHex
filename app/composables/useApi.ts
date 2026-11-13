import type { Ref } from "vue";
// By path: this composable has the same name and shadows the layer's
// auto-import, and only adds the app's own `run` on top of it.
import { useApi as useLayerbaseApi } from "ls-layerbase/app/composables/useApi";

interface RunOptions {
	/** Loading/submitting flag set to `true` on start and back to `false` in `finally`. */
	pending?: Ref<boolean>;
	/** Title shown in the error toast if the action throws. */
	errorTitle?: string;
}

/**
 * Shared error/loading handling for frontend API calls: LS Layerbase's
 * `useApi()` (`notifyError`, `watchFetchError`, `notifySuccess`, … which reach
 * the user as toasts through `app/plugins/notify.ts`), with the app's own `run`.
 *
 * The layer's `run(url, options)` sends one request and expects an
 * `ActionResult` body. This app's `run(action, options)` wraps any async work
 * instead — a loader of several GETs, or a write whose `Success: false`
 * (sent with status 200 here) the page handles itself — and only turns a
 * thrown error into a toast, so a failed request can never leave a spinner
 * stuck or fail silently.
 */
export function useApi() {
	const api = useLayerbaseApi();

	/**
	 * Awaits `action`, returning its result. On failure it shows an error toast
	 * and returns `undefined`. `options.pending` (if given) is set `true` before
	 * the call and reset to `false` in `finally`, so it always clears.
	 *
	 * A single `run` can wrap several sequential awaits (e.g. an `onMounted`
	 * loader) so one failure can't leave the rest stuck.
	 */
	async function run<T>(action: () => Promise<T>, options: RunOptions = {}): Promise<T | undefined> {
		if (options.pending) options.pending.value = true;
		try {
			return await action();
		} catch (error) {
			api.notifyError(error, options.errorTitle);
			return undefined;
		} finally {
			if (options.pending) options.pending.value = false;
		}
	}

	return { ...api, run };
}
