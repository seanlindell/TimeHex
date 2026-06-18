import type { Ref } from "vue";

interface RunOptions {
	/** Loading/submitting flag set to `true` on start and back to `false` in `finally`. */
	pending?: Ref<boolean>;
	/** Title shown in the error toast if the action throws. */
	errorTitle?: string;
}

/**
 * Shared error/loading handling for frontend API calls.
 *
 * - `run` wraps imperative `$fetch` calls: it manages a loading flag and shows a
 *   toast if the request throws, so a failed request can never leave a spinner
 *   stuck or fail silently.
 * - `watchFetchError` surfaces errors from reactive `useFetch` calls as a toast.
 */
export function useApi() {
	const toast = useToast();

	function notifyError(error: unknown, title = "Something went wrong") {
		toast.add({
			title,
			description: getFetchErrorMessage(error),
			color: "error",
			icon: "i-heroicons:exclamation-triangle",
		});
	}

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
			notifyError(error, options.errorTitle);
			return undefined;
		} finally {
			if (options.pending) options.pending.value = false;
		}
	}

	/**
	 * Watches the `error` ref returned by `useFetch` and shows a toast when it is
	 * set. Runs immediately so an error present at mount (e.g. after SSR) is
	 * still surfaced, but only toasts on the client.
	 */
	function watchFetchError(error: Ref<unknown>, title?: string) {
		watch(
			error,
			(value) => {
				if (value && import.meta.client) notifyError(value, title);
			},
			{ immediate: true },
		);
	}

	return { run, watchFetchError, notifyError };
}

/** Best-effort user-facing message from an ofetch `FetchError` (or anything else). */
function getFetchErrorMessage(error: unknown): string {
	if (error && typeof error === "object") {
		const e = error as {
			data?: { message?: string; statusMessage?: string };
			statusMessage?: string;
			message?: string;
		};
		return e.data?.message ?? e.data?.statusMessage ?? e.statusMessage ?? e.message ?? "Please try again.";
	}
	return "Please try again.";
}
