import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parse } from "@vue/compiler-sfc";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * The privacy policy says what the browser keeps (#278). This reads every
 * cookie name and storage key out of the source and fails when one is not
 * listed below with the words of the policy that cover it. When it fails,
 * update "Cookies and local storage" in app/pages/privacy.vue and
 * `lastUpdated` in app/utils/legal.ts, then this list.
 */
const GOOGLE_AND_APPLE = /sign in or sign up with Google or Apple, or link either one to your account, a few short-lived cookies/;
const QUERY_DISPLAY = /how you sort, display and chart the entry query/;
const LAST_QUERY = /the dates and filters of your last entry query, including any words you searched for/;
const LAST_MONTH = /the month you viewed in the month report/;

const KEPT_BY_THE_APP: Record<string, RegExp> = {
	"cookie:apple_link_pending": GOOGLE_AND_APPLE,
	"cookie:apple_oauth_flow": GOOGLE_AND_APPLE,
	"cookie:google_link_state": GOOGLE_AND_APPLE,
	"cookie:google_link_user": GOOGLE_AND_APPLE,
	"cookie:google_signin_state": GOOGLE_AND_APPLE,
	"cookie:oauth_signup_timezone": /the time zone for a new account/,
	"localStorage:entryQueryChartGroupBy": QUERY_DISPLAY,
	"localStorage:entryQueryChartType": QUERY_DISPLAY,
	"localStorage:entryQueryDisplayOptions": QUERY_DISPLAY,
	"localStorage:entryQuerySortBy": QUERY_DISPLAY,
	"localStorage:minimumMiniutes": /the shortest entry to show in entry lists/,
	"localStorage:timehex-timer-reminders": /when you were last active on the site and how long you snoozed the reminder/,
	"localStorage:timehex.dismissedTimezone": /the time zone you were in when you declined to change your saved one/,
	"sessionStorage:customQuery": LAST_QUERY,
	"sessionStorage:includeDeletedBucketsInCustomQuery": LAST_QUERY,
	"sessionStorage:monthlyReportCurrentMonth": LAST_MONTH,
	"sessionStorage:monthlyReportCurrentYear": LAST_MONTH,
};

/** Set by dependencies, so not found by the scan. Kept by hand. */
const KEPT_BY_DEPENDENCIES: Record<string, RegExp> = {
	// nuxt-auth-utils
	"cookie:nuxt-session": /an encrypted cookie that keeps you signed in/,
	"cookie:nuxt-auth-state": GOOGLE_AND_APPLE,
	// @nuxtjs/color-mode
	"localStorage:nuxt-color-mode": /light or dark mode/,
	// vue-router
	"sessionStorage:vue-router:scroll": /how far you had scrolled/,
	// Nuxt's reloadNuxtApp: a time zone change, or a page's script gone after a
	// deploy, which also saves the state, the session's user included
	"sessionStorage:nuxt:reload": /When the site reloads itself, also the page you were on/,
	"sessionStorage:nuxt:reload:state": /a copy of your sign-in details, such as your name and email address/,
};

const ROOT = resolve(__dirname, "../..");

/** Calls that name what they keep, and which argument is the name. */
const KEEPING_CALLS: Record<string, { kind: string; argument: number }> = {
	setCookie: { kind: "cookie", argument: 1 },
	useCookie: { kind: "cookie", argument: 0 },
	useLocalStorage: { kind: "localStorage", argument: 0 },
	useSessionStorage: { kind: "sessionStorage", argument: 0 },
};
const STORAGE_METHODS = new Set(["getItem", "setItem", "removeItem"]);
/** Ways to keep something that the scan can't read a name from. */
const UNREADABLE = new Set([
	"indexedDB", "caches", "cookieStore",
	// VueUse
	"useStorage", "useStorageAsync", "useIDBKeyval", "useCookies", "useDark",
	// h3 (a session is a cookie) and nuxt-auth-utils
	"useSession", "getSession", "updateSession", "openInPopup",
]);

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

/** The text of `const NAME = "…"` or `const NAME = "…" as const`. */
function constantText(node: ts.Node): string | undefined {
	if (!ts.isVariableDeclaration(node) || (ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const) === 0) return undefined;
	const value = node.initializer != null && ts.isAsExpression(node.initializer) ? node.initializer.expression : node.initializer;
	return value != null && ts.isStringLiteralLike(value) ? value.text : undefined;
}

/** The names a set of files keeps, and the uses whose name could not be read. */
function scan(files: SourceFile[]): { kept: string[]; unreadable: string[] } {
	const parsed = files.map(parseSource);
	const kept = new Set<string>();
	const unreadable: string[] = [];

	// What each name declared in a file can hold: the text of a
	// `const KEY = "…"`, or undefined for anything else (a `let`, a parameter).
	// An exported constant can also be used, or auto-imported, by other files.
	const declared = new Map<ts.SourceFile, Map<string, (string | undefined)[]>>();
	const exported = new Map<string, (string | undefined)[]>();
	for (const file of parsed) {
		const own = new Map<string, (string | undefined)[]>();
		visit(file, (node) => {
			if (!(ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) || !ts.isIdentifier(node.name)) return;
			const name = node.name.text;
			const value = constantText(node);
			own.set(name, [...(own.get(name) ?? []), value]);
			const statement = node.parent.parent;
			if (
				ts.isVariableStatement(statement)
				&& statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
			) exported.set(name, [...(exported.get(name) ?? []), value]);
		});
		declared.set(file, own);
	}

	for (const file of parsed) {
		const report = (node: ts.Node) => {
			const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
			unreadable.push(`${file.fileName} (script line ${line}): ${node.parent.getText().slice(0, 100)}`);
		};
		const keep = (kind: string, argument: ts.Expression | undefined, node: ts.Node) => {
			let name: string | undefined;
			if (argument != null && ts.isStringLiteralLike(argument)) name = argument.text;
			else if (argument != null && ts.isIdentifier(argument)) {
				const values = declared.get(file)!.get(argument.text) ?? exported.get(argument.text) ?? [];
				if (values.length === 1) name = values[0];
			}
			if (name == null) report(node);
			else kept.add(`${kind}:${name}`);
		};

		visit(file, (node) => {
			if (ts.isStringLiteralLike(node) && node.text.toLowerCase() === "set-cookie") return report(node);
			if (!ts.isIdentifier(node)) return;
			if (ts.isImportSpecifier(node.parent)) {
				// A renamed import would hide the call from the checks below.
				if (node.parent.propertyName === node && (Object.hasOwn(KEEPING_CALLS, node.text) || UNREADABLE.has(node.text))) report(node);
				return;
			}
			const { parent } = node;

			if (node.text === "localStorage" || node.text === "sessionStorage") {
				// `localStorage`, or the whole of `window.localStorage`.
				const storage = ts.isPropertyAccessExpression(parent) && parent.name === node ? parent : node;
				const access = storage.parent;
				if (ts.isTypeOfExpression(access)) return;
				if (
					ts.isPropertyAccessExpression(access) && access.expression === storage && STORAGE_METHODS.has(access.name.text)
					&& ts.isCallExpression(access.parent) && access.parent.expression === access
				) keep(node.text, access.parent.arguments[0], node);
				else report(node);
				return;
			}
			if (Object.hasOwn(KEEPING_CALLS, node.text)) {
				const { kind, argument } = KEEPING_CALLS[node.text]!;
				if (ts.isCallExpression(parent) && parent.expression === node) keep(kind, parent.arguments[argument], node);
				else report(node);
				return;
			}
			if (UNREADABLE.has(node.text)) return report(node);
			if (
				node.text === "cookie" && ts.isPropertyAccessExpression(parent) && parent.name === node
				&& /(^|\.)document$/.test(parent.expression.getText())
			) report(node);
		});
	}

	return { kept: [...kept].sort(), unreadable };
}

describe("what the browser keeps", () => {
	const found = scan(sourceFiles());

	it("is listed here, name for name", () => {
		expect(found.kept, "update the privacy policy, `lastUpdated`, and KEPT_BY_THE_APP").toEqual(
			Object.keys(KEPT_BY_THE_APP).sort(),
		);
	});

	it("is kept under names this test can read", () => {
		expect(found.unreadable, "use a literal or constant name, or teach the scan about it").toEqual([]);
	});

	it.each(Object.entries({ ...KEPT_BY_THE_APP, ...KEPT_BY_DEPENDENCIES }))("the policy covers %s", (_, words) => {
		const page = readFileSync(join(ROOT, "app/pages/privacy.vue"), "utf8");
		const section = page.match(/<section aria-labelledby="privacy-cookies"[\s\S]*?<\/section>/)?.[0] ?? "";
		const text = section.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
		expect(text).toMatch(words);
	});
});

describe("the scan", () => {
	const scanText = (text: string, name = "example.ts") => scan([{ name, text }]);

	it.each([
		["localStorage.setItem(\"a\", \"1\")", "localStorage:a"],
		["window.sessionStorage?.setItem(`a`, \"1\")", "sessionStorage:a"],
		["const KEY = \"a\"; useLocalStorage(KEY, {})", "localStorage:a"],
		["useSessionStorage<string>(\"a\", \"\")", "sessionStorage:a"],
		["useCookie(\"a\")", "cookie:a"],
		["setCookie(event, \"a\", \"1\")", "cookie:a"],
	])("reads the name in %s", (text, name) => {
		expect(scanText(text)).toEqual({ kept: [name], unreadable: [] });
	});

	it("follows a constant from another file", () => {
		const files = [
			{ name: "names.ts", text: "export const OTHER = \"b\" as const;" },
			{ name: "private.ts", text: "const OTHER = \"c\";" },
			{ name: "page.vue", text: "<script setup lang=\"ts\">useCookie(OTHER)</script>" },
		];
		expect(scan(files)).toEqual({ kept: ["cookie:b"], unreadable: [] });
	});

	it.each([
		"localStorage.setItem(`a-${id}`, \"1\")",
		"localStorage.a = \"1\"",
		"localStorage[\"a\"] = \"1\"",
		"const store = localStorage",
		"const KEY = \"a\"; function keep(KEY: string) { localStorage.setItem(KEY, \"1\") }",
		"let key = \"a\"; localStorage.setItem(key, \"1\")",
		"useSession(event, { name: \"a\", password })",
		"document.cookie = \"a=1\"",
		"appendResponseHeader(event, \"Set-Cookie\", \"a=1\")",
		"indexedDB.open(\"a\")",
		"import { setCookie as put } from \"h3\"",
	])("reports %s", (text) => {
		expect(scanText(text).unreadable).toHaveLength(1);
	});

	it("does not take another file's private constant for a parameter", () => {
		const files = [
			{ name: "private.ts", text: "const COOKIE = \"a\";" },
			{ name: "write.ts", text: "function write(event, COOKIE) { setCookie(event, COOKIE, \"1\") }" },
		];
		expect(scan(files).unreadable).toHaveLength(1);
	});

	it("does not take one export for another of the same name", () => {
		const files = [
			{ name: "one.ts", text: "export const KEY = \"a\";" },
			{ name: "two.ts", text: "export const KEY = `a-${id}`;" },
			{ name: "page.ts", text: "localStorage.setItem(KEY, \"1\")" },
		];
		expect(scan(files).unreadable).toHaveLength(1);
	});

	it("ignores comments and typeof guards", () => {
		expect(scanText("if (typeof localStorage !== \"undefined\") run()")).toEqual({ kept: [], unreadable: [] });
		expect(scanText("// localStorage.setItem(\"a\", \"1\")")).toEqual({ kept: [], unreadable: [] });
	});
});
