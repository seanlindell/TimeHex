/**
 * Whether the current legal page was opened from the iOS or Android app
 * (`?app=1`, #401), and a link helper that carries the flag across legal pages
 * without keeping any cookie or browser storage.
 */
export function useLegalView() {
	const route = useRoute();
	const isAppView = computed(() => isAppLegalQuery(route.query.app));
	const legalLink = (path: string) => legalPageTarget(path, isAppView.value);
	return { isAppView, legalLink };
}
