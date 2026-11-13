/**
 * Shows LS Layerbase's notifications (`useApi().notifyError`,
 * `watchFetchError`, …) as Nuxt UI toasts. The layer has no UI of its own; it
 * calls the `layerbase:notify` hook and leaves the look to the app.
 */
const ICONS = {
	error: "i-lucide-triangle-alert",
	warning: "i-lucide-triangle-alert",
	info: "i-lucide-info",
	success: "i-lucide-circle-check",
} as const;

export default defineNuxtPlugin((nuxtApp) => {
	const toast = useToast();

	nuxtApp.hook("layerbase:notify", ({ kind, title, message }) => {
		toast.add({ title, description: message, color: kind, icon: ICONS[kind] });
	});
});
