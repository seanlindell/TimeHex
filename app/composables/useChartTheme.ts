/**
 * Resolves the app's theme tokens to concrete colour values for echarts.
 *
 * echarts draws to a canvas, so it can't consume `var(--ui-text)` directly — the
 * values have to be read out of the DOM and handed over as plain strings, and
 * re-read whenever the colour mode flips.
 */
export function useChartTheme() {
	const colorMode = useColorMode();

	// Fallbacks match the panel tokens in assets/css/main.css so SSR and the
	// pre-hydration frame don't flash a wrong colour.
	const fallbacks = {
		light: {
			text: "#101a1c",
			muted: "#52655f",
			border: "#d5dedb",
			bg: "#ffffff",
		},
		dark: {
			text: "#e4ecea",
			muted: "#8fa3a0",
			border: "#26363b",
			bg: "#1b282c",
		},
	};

	const tokens = ref(fallbacks.dark);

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
			// A tooltip is a raised panel, one step lighter than the card it floats over.
			bg: pick("--ui-bg-elevated", defaults.bg),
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
