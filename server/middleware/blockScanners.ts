// Vulnerability scanners constantly probe for WordPress/PHP paths (and other
// junk like /sitemap.xml) that don't exist in this app. Without this guard,
// each probe falls through to SSR and vue-router logs a
// [VUE_ROUTER_R0004] "No match found" warning, flooding production logs.
// Answer them with a plain 404 here so they never reach SSR.
const scannerPathPattern =
	/(^\/(wp-|wordpress|cgi-bin|\.env|\.git|sitemap\.xml$))|(\.php$)|(\/wp-(admin|content|includes|json|login))/i;

export default defineEventHandler((event) => {
	const queryStart = event.path.indexOf("?");
	const path = queryStart === -1 ? event.path : event.path.slice(0, queryStart);
	if (scannerPathPattern.test(path)) {
		setResponseStatus(event, 404);
		setResponseHeader(event, "Content-Type", "text/plain");
		return "Not Found";
	}
});
