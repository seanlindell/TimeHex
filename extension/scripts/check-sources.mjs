// Builds the Firefox extension from its source package, the way Mozilla's
// reviewers do (README.md), and fails unless the result is the package itself.
// Run by `pnpm check:sources`, which makes both zips first.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const { name, version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const zip = (/** @type {string} */ kind) => join(root, ".output", `${name}-${version}-${kind}.zip`);

/** @param {string} directory */
function filesIn(directory) {
	return readdirSync(directory, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name).slice(directory.length + 1))
		.sort();
}

// Outside the repository, so that nothing missing from the package is found there.
const work = mkdtempSync(join(tmpdir(), "timehex-sources-"));
try {
	const submitted = join(work, "submitted");
	const sources = join(work, "sources");
	execFileSync("unzip", ["-q", zip("firefox"), "-d", submitted]);
	execFileSync("unzip", ["-q", zip("sources"), "-d", sources]);

	const extension = join(sources, "extension");
	execFileSync("pnpm", ["install", "--frozen-lockfile"], { cwd: extension, stdio: "inherit" });
	execFileSync("pnpm", ["build:firefox"], { cwd: extension, stdio: "inherit" });

	const built = join(extension, ".output", "firefox-mv3");
	const files = [...new Set([...filesIn(submitted), ...filesIn(built)])].sort();
	const read = (/** @type {string} */ path) => {
		try {
			return readFileSync(path);
		} catch {
			return null;
		}
	};
	const different = files.filter((file) => {
		const [expected, actual] = [read(join(submitted, file)), read(join(built, file))];
		return expected == null || actual == null || !expected.equals(actual);
	});
	if (files.length === 0 || different.length > 0) {
		console.error(`The source package does not build the Firefox package. Different or missing: ${different.join(", ") || "every file"}`);
		process.exitCode = 1;
	} else {
		console.log(`The source package builds the Firefox package: ${files.length} identical files.`);
	}
} finally {
	rmSync(work, { recursive: true, force: true });
}
