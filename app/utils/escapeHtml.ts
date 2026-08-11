/**
 * Escapes a string for interpolation into an HTML fragment.
 *
 * echarts tooltip `formatter` callbacks return raw HTML, and the labels we put in
 * them are user-controlled (bucket codes, bucket names, tag names), so they have to
 * be escaped on the way in.
 */
export default function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}
