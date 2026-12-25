import type { TriggerUrlMatch, UrlPattern, UrlPatternKind } from "./definition";

/**
 * Matching a page's address against a trigger's patterns. Shared by the
 * server (which only checks that a pattern compiles, and that a redirect does
 * not point back into its own trigger) and the extension (which runs it on
 * every navigation, so a compiled pattern is cached by its text).
 *
 * Only `http:` and `https:` pages are ever matched: a browser's own pages,
 * extension pages, `file:` and `data:` addresses never set a trigger off.
 */

export const MAX_PATTERN_LENGTH = 500;

/** Thrown for a pattern that cannot be used; `message` is for the person editing it. */
export class UrlPatternError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "UrlPatternError";
	}
}

/**
 * The canonical spelling of a pattern's value. A domain may be pasted as an
 * address (`https://www.youtube.com/watch?v=…`) and is cut down to its host,
 * lower-cased and converted to punycode, which is how the browser reports it.
 */
export function normalizeUrlPatternValue(kind: UrlPatternKind, raw: string): string {
	const value = raw.trim();
	if (value.length === 0) throw new UrlPatternError("Enter something to match.");
	if (value.length > MAX_PATTERN_LENGTH) throw new UrlPatternError(`A pattern can be at most ${MAX_PATTERN_LENGTH} characters.`);

	if (kind !== "domain") return value;

	const notADomain = new UrlPatternError("That isn't a domain like youtube.com.");

	let host = value.toLowerCase();
	if (host.includes("://")) {
		try {
			host = new URL(host).hostname;
		} catch {
			throw notADomain;
		}
	}
	// "*.example.com" means what "example.com" already does; a path, a port
	// or a trailing dot pasted along with the host is dropped.
	host = host.replace(/^\*\./, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
	if (host.length === 0 || host.includes("@")) throw notADomain;

	// The URL parser converts an international name to punycode, which is
	// the spelling the browser reports for the page.
	let parsed: string;
	try {
		parsed = new URL(`http://${host}/`).hostname;
	} catch {
		throw notADomain;
	}
	const isName = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(parsed);
	const isIpv6 = /^\[[0-9a-f:.]+\]$/.test(parsed);
	if (!isName && !isIpv6) throw notADomain;
	return parsed;
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

type CompiledPattern = (url: URL) => boolean;

const compiledCache = new Map<string, CompiledPattern>();
const COMPILED_CACHE_LIMIT = 1000;

/** The address without its scheme: `www.reddit.com/r/x?y`. */
function withoutScheme(url: URL): string {
	return url.href.slice(url.protocol.length + 2);
}

/**
 * Turns a pattern into a test. Throws `UrlPatternError` for a regular
 * expression that does not compile. The value is expected to be normalized
 * (`normalizeUrlPatternValue`).
 */
export function compileUrlPattern(pattern: UrlPattern): CompiledPattern {
	const key = `${pattern.kind}\u0000${pattern.value}`;
	const cached = compiledCache.get(key);
	if (cached) return cached;

	let compiled: CompiledPattern;
	switch (pattern.kind) {
		case "domain": {
			const domain = pattern.value.toLowerCase();
			compiled = (url) => url.hostname === domain || url.hostname.endsWith(`.${domain}`);
			break;
		}
		case "prefix": {
			const prefix = pattern.value.toLowerCase();
			compiled = (url) => url.href.toLowerCase().startsWith(prefix);
			break;
		}
		case "contains": {
			const needle = pattern.value.toLowerCase();
			compiled = (url) => url.href.toLowerCase().includes(needle);
			break;
		}
		case "wildcard": {
			const hasScheme = pattern.value.includes("://");
			const source = `^${pattern.value.split("*").map(escapeRegExp).join(".*")}$`;
			const expression = new RegExp(source, "i");
			compiled = (url) => expression.test(hasScheme ? url.href : withoutScheme(url));
			break;
		}
		case "regex": {
			let expression: RegExp;
			try {
				expression = new RegExp(pattern.value, "i");
			} catch {
				throw new UrlPatternError("That regular expression doesn't compile.");
			}
			compiled = (url) => {
				expression.lastIndex = 0;
				return expression.test(url.href);
			};
			break;
		}
		default:
			throw new UrlPatternError("Unknown pattern kind.");
	}

	if (compiledCache.size >= COMPILED_CACHE_LIMIT) compiledCache.clear();
	compiledCache.set(key, compiled);
	return compiled;
}

/** The address as a URL when it is a web page triggers may act on, otherwise null. */
export function parseWebUrl(address: string | null | undefined): URL | null {
	if (!address) return null;
	try {
		const url = new URL(address);
		return url.protocol === "http:" || url.protocol === "https:" ? url : null;
	} catch {
		return null;
	}
}

/** Whether a trigger's patterns take in this address: an `include` matches and no `exclude` does. */
export function matchesTriggerUrl(match: TriggerUrlMatch, address: string | URL | null | undefined): boolean {
	const url = address instanceof URL ? address : parseWebUrl(address);
	if (url == null || (url.protocol !== "http:" && url.protocol !== "https:")) return false;

	const test = (pattern: UrlPattern): boolean => {
		try {
			return compileUrlPattern(pattern)(url);
		} catch {
			return false;
		}
	};

	return match.include.some(test) && !match.exclude.some(test);
}
