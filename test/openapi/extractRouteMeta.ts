import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import type { HandlerMetaEntry } from "~~/shared/types/openApi";

/**
 * Reads `defineRouteMeta` out of the route files the way Nitro's build does
 * (`nitro:handlers-meta`: the first top-level `defineRouteMeta(…)` call, its
 * argument turned into a value), so the tests see the metadata the built
 * server will serve without running a build.
 *
 * Stricter than Nitro on purpose. Nitro keeps only object, array and literal
 * nodes and silently drops the rest — an identifier, a spread, `-1`, a
 * template string — and filters falsy values (`null`, `0`, `false`, `""`) out
 * of arrays. Here each of those throws, naming the file, so metadata that would
 * lose a piece on the way to the spec fails the suite instead.
 */

const ROUTE_ROOT = join(process.cwd(), "server", "api");
const METHOD_SUFFIX = /\.(get|post|put|patch|delete|head|options)$/;

export type RouteFile = {
	/** Relative to the repository root, e.g. `server/api/bucket/[id].get.ts`. */
	file: string;
	/** As Nitro registers it, e.g. `/api/bucket/:id`. */
	route: string;
	method: string | undefined;
	source: string;
};

function walk(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		return entry.isDirectory()
			? walk(path)
			: entry.name.endsWith(".ts")
				? [path]
				: [];
	});
}

export function routeFiles(): RouteFile[] {
	return walk(ROUTE_ROOT)
		.sort()
		.map((path) => {
			let name = relative(ROUTE_ROOT, path)
				.split(sep)
				.join("/")
				.replace(/\.ts$/, "");
			const method = METHOD_SUFFIX.exec(name)?.[1];
			name = name.replace(METHOD_SUFFIX, "").replace(/(^|\/)index$/, "");
			const route = `/api/${name}`
				.replace(/\[\.\.\.(\w+)\]/g, "**:$1")
				.replace(/\[(\w+)\]/g, ":$1")
				.replace(/\/$/, "");
			return {
				file: relative(process.cwd(), path).split(sep).join("/"),
				route,
				method,
				source: readFileSync(path, "utf8"),
			};
		});
}

function toValue(node: ts.Expression, file: string): unknown {
	if (ts.isObjectLiteralExpression(node)) {
		const result: Record<string, unknown> = {};
		for (const property of node.properties) {
			if (!ts.isPropertyAssignment(property)) {
				throw new Error(
					`${file}: ${property.getText()} is not a plain property; Nitro would drop it`,
				);
			}
			const key = property.name;
			if (
				!ts.isIdentifier(key) &&
				!ts.isStringLiteral(key) &&
				!ts.isNumericLiteral(key)
			) {
				throw new Error(
					`${file}: computed key ${key.getText()}; Nitro would drop it`,
				);
			}
			result[key.text] = toValue(property.initializer, file);
		}
		return result;
	}
	if (ts.isArrayLiteralExpression(node)) {
		return node.elements.map((element) => {
			const value = toValue(element, file);
			if (!value)
				throw new Error(
					`${file}: ${element.getText()} in an array; Nitro filters falsy array elements out`,
				);
			return value;
		});
	}
	if (ts.isStringLiteral(node)) return node.text;
	if (ts.isNumericLiteral(node)) return Number(node.text);
	if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
	if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
	if (node.kind === ts.SyntaxKind.NullKeyword) return null;
	throw new Error(
		`${file}: ${node.getText()} is not a literal; Nitro would turn it into undefined`,
	);
}

/** The `defineRouteMeta` argument of one file, or null when it declares none. */
export function extractRouteMeta(route: RouteFile): HandlerMetaEntry["meta"] {
	const sourceFile = ts.createSourceFile(
		route.file,
		route.source,
		ts.ScriptTarget.Latest,
		true,
	);
	for (const statement of sourceFile.statements) {
		if (
			ts.isExpressionStatement(statement) &&
			ts.isCallExpression(statement.expression) &&
			ts.isIdentifier(statement.expression.expression) &&
			statement.expression.expression.text === "defineRouteMeta" &&
			statement.expression.arguments.length === 1
		) {
			return toValue(
				statement.expression.arguments[0]!,
				route.file,
			) as HandlerMetaEntry["meta"];
		}
	}
	return null;
}

/** Every route as Nitro's handler list would carry it. */
export function handlersFromRouteFiles(): HandlerMetaEntry[] {
	return routeFiles().map((route) => ({
		route: route.route,
		method: route.method,
		meta: extractRouteMeta(route),
	}));
}
