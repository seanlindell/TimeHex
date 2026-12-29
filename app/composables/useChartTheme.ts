/**
 * Resolves the app's theme tokens to concrete colour and font values for echarts.
 *
 * echarts draws to a canvas, so it can't consume `var(--ui-text)` directly — the
 * values have to be read out of the DOM and handed over as plain strings, and
 * re-read whenever the colour mode flips.
 */
export function useChartTheme() {
	const colorMode = useColorMode();

	// Fallbacks match Nuxt UI's neutral palette so SSR and the pre-hydration frame
	// don't flash a wrong colour.
	const fallbacks = {
		light: {
			text: "#111827",
			muted: "#6b7280",
			border: "#e5e7eb",
			bg: "#ffffff",
			font: "sans-serif",
		},
		dark: {
			text: "#f9fafb",
			muted: "#9ca3af",
			border: "#374151",
			bg: "#111827",
			font: "sans-serif",
		},
	};

	const tokens = ref(fallbacks.light);

	function read() {
		if (typeof window === "undefined") return;
		const styles = getComputedStyle(document.documentElement);
		const pick = (name: string, fallback: string) =>
			styles.getPropertyValue(name).trim() || fallback;

		const defaults =
			colorMode.value === "dark" ? fallbacks.dark : fallbacks.light;

		tokens.value = {
			text: pick("--ui-text", defaults.text),
			muted: pick("--ui-text-muted", defaults.muted),
			border: pick("--ui-border", defaults.border),
			bg: pick("--ui-bg", defaults.bg),
			font: getComputedStyle(document.body).fontFamily || defaults.font,
		};
	}

	onMounted(read);
	// The colour-mode class lands on <html> before this fires, so re-reading here
	// picks up the new token values rather than the old ones.
	watch(() => colorMode.value, () => nextTick(read));

	return {
		textColor: computed(() => tokens.value.text),
		mutedColor: computed(() => tokens.value.muted),
		borderColor: computed(() => tokens.value.border),
		bgColor: computed(() => tokens.value.bg),
		fontFamily: computed(() => tokens.value.font),
	};
}
