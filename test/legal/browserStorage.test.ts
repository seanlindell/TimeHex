import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parse } from "@vue/compiler-sfc";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * The privacy policy says what the browser keeps (#278). This fails when the
 * source writes a cookie or storage key that is not listed below with the
 * subject of the policy that covers it. When it does, update "Cookies and
 * local storage" in app/pages/privacy.vue and `lastUpdated` in
 * app/utils/legal.ts, then this list.
 *
 * Only a plain write whose name can be read counts. Anything else is passed
 * over: this misses an unusual write rather than fail on harmless code.
 */
const KEPT_BY_THE_APP: Record<string, RegExp> = {
	"cookie:apple_link_pending": /Google or Apple/,
	"cookie:apple_oauth_flow": /Google or Apple/,
	"cookie:google_link_state": /Google or Apple/,
	"cookie:google_link_user": /Google or Apple/,
	"cookie:google_signin_state": /Google or Apple/,
	"cookie:oauth_signup_timezone": /time zone/,
	"localStorage:entryQueryChartGroupBy": /entry query/,
	"localStorage:entryQueryChartType": /entry query/,
	"localStorage:entryQueryDisplayOptions": /entry query/,
	"localStorage:entryQuerySortBy": /entry query/,
	"localStorage:minimumMiniutes": /entry lists/,
	"localStorage:timehex-timer-reminders": /reminder/,
	"localStorage:timehex.dismissedTimezone": /time zone/,
	"sessionStorage:customQuery": /entry query/,
	"sessionStorage:includeDeletedBucketsInCustomQuery": /entry query/,
	"sessionStorage:monthlyReportCurrentMonth": /month report/,
	"sessionStorage:monthlyReportCurrentYear": /month report/,
	"sessionStorage:timehex.signInReturn": /return after signing in/,
};

/** Written by dependencies, so not found by the scan. Kept by hand. */
const KEPT_BY_DEPENDENCIES: Record<string, RegExp> = {
	// nuxt-auth-utils
	"cookie:nuxt-session": /session cookie/,
	"cookie:nuxt-auth-state": /Google or Apple/,
	// @nuxtjs/color-mode
	"localStorage:nuxt-color-mode": /dark mode/,
	// vue-router
	"sessionStorage:vue-router:scroll": /scrolled/,
	// Nuxt's reloadNuxtApp: a time zone change, or a page's script gone after a
	// deploy, which also saves the state, the session's user included
	"sessionStorage:nuxt:reload": /reloads/,
	"sessionStorage:nuxt:reload:state": /name and email address/,
};
const LISTED = { ...KEPT_BY_THE_APP, ...KEPT_BY_DEPENDENCIES };

const ROOT = resolve(__dirname, "../..");

/** The helpers that write under a name, and which argument is the name. */
const HELPERS = new Map([
	["setCookie", { kind: "cookie", argument: 1 }],
	["useCookie", { kind: "cookie", argument: 0 }],
	["useLocalStorage", { kind: "localStorage", argument: 0 }],
	["useSessionStorage", { kind: "sessionStorage", argument: 0 }],
]);
const BROWSER_NAMES = new Set([...HELPERS.keys(), "localStorage", "sessionStorage", "window", "globalThis"]);
const HELPER_MODULES = new Set(["h3", "#imports", "#app", "nuxt/app", "@vueuse/core"]);

interface SourceFile {
	name: string;
	text: string;
}

function sourceFiles(): SourceFile[] {
	return ["app", "server", "shared"].flatMap((directory) =>
		readdirSync(join(ROOT, directory), { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile() && /\.(vue|[cm]?[jt]s)$/.test(entry.name))
			.map((entry) => {
				const path = join(entry.parentPath, entry.name);
				return { name: relative(ROOT, path), text: readFileSync(path, "utf8") };
			}),
	);
}

function parseSource({ name, text }: SourceFile): ts.SourceFile {
	let script = text;
	if (name.endsWith(".vue")) {
		const { descriptor } = parse(text, { filename: name });
		script = [descriptor.script?.content, descriptor.scriptSetup?.content].join("\n");
	}
	return ts.createSourceFile(name, script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function visit(node: ts.Node, callback: (node: ts.Node) => void) {
	callback(node);
	ts.forEachChild(node, (child) => visit(child, callback));
}

/**
 * Every name a file declares or imports, with the text of a `const NAME = "…"`
 * and undefined for anything else. Two imports are left out: a helper from its
 * own module is still that helper, and a constant is found among the exports.
 */
function declarations(file: ts.SourceFile) {
	const own = new Map<string, (string | undefined)[]>();
	const exported = new Map<string, (string | undefined)[]>();
	visit(file, (node) => {
		if (!ts.isIdentifier(node)) return;
		const parent = node.parent as ts.NamedDeclaration;
		// `other.name` and the keys of objects, classes and types declare nothing.
		if (parent.name !== node || ts.isPropertyAccessExpression(parent)) return;
		if (ts.isObjectLiteralElement(parent) || ts.isClassElement(parent) || ts.isTypeElement(parent)) return;
		if (ts.isImportSpecifier(parent) && parent.propertyName == null) {
			const from = parent.parent.parent.parent.moduleSpecifier;
			if (!BROWSER_NAMES.has(node.text) || (ts.isStringLiteral(from) && HELPER_MODULES.has(from.text))) return;
		}
		let value: string | undefined;
		if (ts.isVariableDeclaration(parent) && ts.getCombinedNodeFlags(parent) & ts.NodeFlags.Const && parent.initializer != null) {
			const initializer = ts.isAsExpression(parent.initializer) ? parent.initializer.expression : parent.initializer;
			if (ts.isStringLiteralLike(initializer)) value = initializer.text;
		}
		const isExported = ts.isExportSpecifier(parent) || ts.getCombinedModifierFlags(parent) & ts.ModifierFlags.Export;
		for (const names of isExported ? [own, exported] : [own]) names.set(node.text, [...(names.get(node.text) ?? []), value]);
	});
	return { own, exported };
}

/** Whether a helper call only reads or clears: a read-only `useCookie`, an emptied cookie. */
function keepsNothing(name: string, args: readonly ts.Expression[]): boolean {
	if (name === "setCookie") return args[2] != null && ts.isStringLiteralLike(args[2]) && args[2].text === "";
	if (name !== "useCookie" || args[1] == null) return false;
	return !ts.isObjectLiteralExpression(args[1])
		|| args[1].properties.some((property) => !ts.isPropertyAssignment(property) || property.name.getText() === "readonly");
}

/** The cookies and storage keys a set of files writes. */
function scan(files: SourceFile[]): string[] {
	const parsed = files.map(parseSource).map((file) => ({ file, ...declarations(file) }));
	const exported = new Map<string, (string | undefined)[]>();
	for (const file of parsed) {
		for (const [name, values] of file.exported) exported.set(name, [...(exported.get(name) ?? []), ...values]);
	}
	const kept = new Set<string>();

	for (const { file, own } of parsed) {
		// Not the browser's or the library's when the project declares the name.
		const isOurs = (name: string) => own.has(name) || exported.has(name);
		const keep = (kind: string, argument: ts.Expression | undefined) => {
			if (argument == null) return;
			if (ts.isStringLiteralLike(argument)) kept.add(`${kind}:${argument.text}`);
			if (!ts.isIdentifier(argument)) return;
			const values = own.get(argument.text) ?? exported.get(argument.text) ?? [];
			if (values.length === 1 && values[0] != null) kept.add(`${kind}:${values[0]}`);
		};

		visit(file, (node) => {
			if (!ts.isCallExpression(node)) return;
			const called = node.expression;
			if (ts.isIdentifier(called)) {
				const helper = HELPERS.get(called.text);
				if (helper == null || isOurs(called.text) || keepsNothing(called.text, node.arguments)) return;
				keep(helper.kind, node.arguments[helper.argument]);
			} else if (ts.isPropertyAccessExpression(called) && called.name.text === "setItem") {
				const storage = /^(?:(window|globalThis)\??\.)?(localStorage|sessionStorage)$/.exec(called.expression.getText());
				if (storage != null && !isOurs(storage[1] ?? storage[2]!)) keep(storage[2]!, node.arguments[0]);
			}
		});
	}

	return [...kept].sort();
}

describe("what the browser keeps", () => {
	it("is listed here", () => {
		const unlisted = scan(sourceFiles()).filter((name) => !Object.hasOwn(LISTED, name));
		expect(unlisted, "update the privacy policy and `lastUpdated`, then the list in this file").toEqual([]);
	});

	it.each(Object.entries(LISTED))("the policy covers %s", (_, subject) => {
		const page = readFileSync(join(ROOT, "app/pages/privacy.vue"), "utf8");
		const section = page.match(/<section aria-labelledby="privacy-cookies"[\s\S]*?<\/section>/)?.[0] ?? "";
		expect(section.replace(/<[^>]+>/g, "").replace(/\s+/g, " ")).toMatch(subject);
	});
});

describe("the scan", () => {
	const scanText = (...texts: string[]) => scan(texts.map((text, index) => ({ name: `${index}.ts`, text })));

	it.each([
		["localStorage.setItem(\"a\", \"1\")", "localStorage:a"],
		["window.sessionStorage?.setItem(`a`, \"1\")", "sessionStorage:a"],
		["const KEY = \"a\" as const; useLocalStorage(KEY, {})", "localStorage:a"],
		["import { useSessionStorage } from \"@vueuse/core\"; useSessionStorage<string>(\"a\", \"\")", "sessionStorage:a"],
		["useCookie(\"a\")", "cookie:a"],
		["setCookie(event, \"a\", \"1\")", "cookie:a"],
		["useCookie(\"a\", { maxAge: 60 })", "cookie:a"],
	])("finds the write in %s", (text, name) => {
		expect(scanText(text)).toEqual([name]);
	});

	it("follows a constant into a page", () => {
		expect(scan([
			{ name: "names.ts", text: "export const KEY = \"a\";" },
			{ name: "page.vue", text: "<script setup lang=\"ts\">import { KEY } from \"./names\"; useCookie(KEY)</script>" },
		])).toEqual(["cookie:a"]);
	});

	it.each([
		// Names that only look like storage.
		"const caches = new Map(); caches.set(\"a\", 1)",
		"function getSession(cookie: string) { return cookie } getSession(\"a\")",
		"interface Options { localStorage: string; setCookie: boolean }",
		"const options = { localStorage: \"a\", setCookie: \"a\", cookieStore: \"a\" }",
		"repository.setCookie(event, \"a\"); request.cookie = \"a\"",
		"device.localStorage.setItem(\"a\", \"1\")",
		"cart.setItem(\"a\", 1)",
		// The project's own things under a browser or library name.
		"function setCookie(jar, name) {} setCookie(jar, \"a\")",
		"import { setCookie } from \"./jar\"; setCookie(jar, \"a\")",
		"import { put as useCookie } from \"h3\"; useCookie(\"a\")",
		"function save(localStorage: Cart) { localStorage.setItem(\"a\", 1) }",
		"const { useLocalStorage } = tools; useLocalStorage(\"a\")",
		"import * as localStorage from \"./memory\"; localStorage.setItem(\"a\", \"1\")",
		"import { localStorage } from \"./memory\"; localStorage.setItem(\"a\", \"1\")",
		"class sessionStorage { static setItem() {} } sessionStorage.setItem(\"a\", \"1\")",
		// Uses that keep nothing new, or whose name can't be read.
		"if (typeof localStorage !== \"undefined\" && window.localStorage) run()",
		"localStorage.getItem(\"a\"); localStorage.removeItem(\"a\"); deleteCookie(event, \"a\")",
		"useCookie(\"a\", { readonly: true }); useCookie(\"a\", options); setCookie(event, \"a\", \"\", { maxAge: 0 })",
		"function save(key: string) { localStorage.setItem(key, \"1\") }",
		"// localStorage.setItem(\"a\", \"1\")\nconst text = \"document.cookie\"",
	])("passes over %s", (text) => {
		expect(scanText(text)).toEqual([]);
	});

	it("passes over names another file gives a different meaning", () => {
		expect(scanText("export function useCookie(name) {}", "useCookie(\"a\")")).toEqual([]);
		expect(scanText("function setCookie(jar, name) {} export { setCookie };", "setCookie(jar, \"a\")")).toEqual([]);
		expect(scanText("export const KEY = \"a\";", "function save(KEY) { localStorage.setItem(KEY, \"1\") }")).toEqual([]);
	});
});
