import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

// The built server refuses to boot with the `.env.example` session secret
// (server/plugins/00.0.sessionSecret.ts). Every other spec proves a random
// secret boots; this one starts a second copy of the build with the
// placeholder and expects it to stop, saying why, before it touches the
// database (the URL below points at nothing).
test("the built server refuses to start with the placeholder session secret", async () => {
	const child = spawn(process.execPath, [resolve(".output/server/index.mjs")], {
		cwd: process.cwd(),
		env: {
			...process.env,
			NODE_ENV: "production",
			NITRO_HOST: "127.0.0.1",
			NITRO_PORT: "0",
			DATABASE_URL: "postgres://127.0.0.1:9/timehex_never_connected",
			NUXT_SESSION_PASSWORD: "change-me-to-a-random-32+-char-string",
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
		child.on("exit", (code) => {
			clearTimeout(timer);
			resolveExit(code);
		});
	});

	expect(output).toContain("Refusing to start: NUXT_SESSION_PASSWORD is still the placeholder from .env.example");
	expect(exitCode).toBe(1);
});
