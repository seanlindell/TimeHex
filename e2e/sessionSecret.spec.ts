import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

// The built server refuses to boot with the `.env.example` session secret
// (server/plugins/00.0.sessionSecret.ts). Every other spec proves a random
// secret boots; this one starts a second copy of the build with the
// placeholder and expects it to stop, saying why, before it touches the
// database (the URL below points at nothing).

/** Starts a second copy of the build with `env` and waits for it to stop on its own. */
async function bootWith(env: Record<string, string>): Promise<{ output: string; exitCode: number | null }> {
	const child = spawn(process.execPath, [resolve(".output/server/index.mjs")], {
		cwd: process.cwd(),
		env: {
			...process.env,
			NODE_ENV: "production",
			NITRO_HOST: "127.0.0.1",
			NITRO_PORT: "0",
			DATABASE_URL: "postgres://127.0.0.1:9/timehex_never_connected",
			...env,
		},
		stdio: ["ignore", "pipe", "pipe"],
	});

	let output = "";
	child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
	child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));

	const exitCode = await new Promise<number | null>((resolveExit) => {
		const timer = setTimeout(() => {
			child.kill("SIGKILL");
			resolveExit(null);
		}, 20_000);
		// `close`, not `exit`: it fires only after stdout and stderr have
		// drained, so the log assertions see everything the server wrote.
		child.on("close", (code) => {
			clearTimeout(timer);
			resolveExit(code);
		});
	});

	return { output, exitCode };
}

test("the built server refuses to start with the placeholder session secret", async () => {
	const { output, exitCode } = await bootWith({ NUXT_SESSION_PASSWORD: "change-me-to-a-random-32+-char-string" });

	expect(output).toContain("Refusing to start: NUXT_SESSION_PASSWORD is still the placeholder from .env.example");
	expect(exitCode).toBe(1);
});

// nuxt-auth-utils seals sessions with NUXT_SESSION_PASSWORD whenever it is set,
// even to nothing, while Nitro's runtime config prefers NITRO_SESSION_PASSWORD.
// The guard has to check the value sessions will really use, the empty one.
test("the built server refuses an empty session secret even when NITRO_SESSION_PASSWORD is set", async () => {
	const { output, exitCode } = await bootWith({
		NUXT_SESSION_PASSWORD: "",
		NITRO_SESSION_PASSWORD: `k${randomBytes(32).toString("hex")}`,
	});

	expect(output).toContain("Refusing to start: NUXT_SESSION_PASSWORD is not set");
	expect(exitCode).toBe(1);
});
