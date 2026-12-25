import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Starts `nuxt preview` with the checkout's `drizzle/` folder passed through
 * `NUXT_LAYERBASE_MIGRATIONS_FOLDER` (unless the caller already set one).
 *
 * `nuxt preview` runs `node server/index.mjs` with `.output` as its working
 * directory, where the default relative `./drizzle` path does not exist
 * (PLAT-1). Passing the resolved path keeps `pnpm preview` (and any forwarded
 * flags like `--port`) working out of the box.
 *
 * @param {NodeJS.ProcessEnv} [baseEnv]
 * @param {string} [cwd]
 * @returns {NodeJS.ProcessEnv}
 */
export function previewEnvironment(baseEnv = process.env, cwd = process.cwd()) {
	const existing = baseEnv.NUXT_LAYERBASE_MIGRATIONS_FOLDER?.trim();
	return {
		...baseEnv,
		NUXT_LAYERBASE_MIGRATIONS_FOLDER: existing ? baseEnv.NUXT_LAYERBASE_MIGRATIONS_FOLDER : resolve(cwd, "drizzle"),
	};
}

const isDirectRun = process.argv[1] != null && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
	const nuxtBin = resolve(process.cwd(), "node_modules/nuxt/bin/nuxt.mjs");
	const child = spawn(process.execPath, [nuxtBin, "preview", ...process.argv.slice(2)], {
		cwd: process.cwd(),
		env: previewEnvironment(),
		stdio: "inherit",
	});

	for (const signal of ["SIGINT", "SIGTERM"]) {
		process.on(signal, () => child.kill(signal));
	}

	child.on("exit", (code, signal) => {
		if (signal) {
			process.kill(process.pid, signal);
			return;
		}
		process.exit(code ?? 1);
	});
}
