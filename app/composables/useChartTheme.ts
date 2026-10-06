/**
 * Resolves the app's theme tokens to concrete colour values for echarts.
 *
 * echarts draws to a canvas, so it can't consume `var(--ui-text)` directly — the
 * values have to be read out of the DOM and handed over as plain strings, and
 * re-read whenever the colour mode flips.
 */
export function useChartTheme() {
	const colorMode = useColorMode();

	// Fallbacks match the tokens in assets/css/main.css so SSR and the
	// pre-hydration frame don't flash a wrong colour.
	const fallbacks = {
		light: {
			text: "#0f2e24",
			muted: "#5f7a70",
			border: "#d9e5df",
			bg: "#ffffff",
		},
		dark: {
			text: "#eaf3ee",
			muted: "#93aba0",
			border: "#24362f",
			bg: "#16241f",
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
			// Chart tooltips are surfaces, not paper.
			bg: pick("--tiles-surface", defaults.bg),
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
	};
}
