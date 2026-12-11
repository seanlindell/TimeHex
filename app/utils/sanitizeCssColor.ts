import { isHexColor } from "~~/shared/utils/color";

const FUNCTIONAL_COLOR_PATTERN = /^(?:rgba?|hsla?)\([\d.,%\s/]+\)$/i;
const NAMED_COLOR_PATTERN = /^[a-z]{1,30}$/i;

/**
 * Validates a CSS color string before interpolating it into an ECharts HTML
 * tooltip `style` attribute (SEC2-10). Legacy bucket/tag rows can hold
 * unvalidated strings, so anything outside a simple hex, functional
 * `rgb()`/`hsl()`, or single-word named color falls back to `"transparent"`.
 */
export default function sanitizeCssColor(value: unknown): string {
	if (typeof value !== "string") return "transparent";
	const trimmed = value.trim();
	if (
		isHexColor(trimmed)
		|| FUNCTIONAL_COLOR_PATTERN.test(trimmed)
		|| NAMED_COLOR_PATTERN.test(trimmed)
	) {
		return trimmed;
	}
	return "transparent";
}
