/** Return to the page that opened the form, or replace a direct visit with its fallback. */
export function useFormReturn() {
	const router = useRouter();

	return (fallback: string) => {
		if (router.options.history.state.back != null) {
			router.back();
			return;
		}

		return router.replace(fallback);
	};
}
