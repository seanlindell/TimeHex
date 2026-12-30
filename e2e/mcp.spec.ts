import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/client";
import AxeBuilder from "@axe-core/playwright";
import { uniqueCode } from "./support/data";
import { expect, test } from "./support/fixtures";

/**
 * `/mcp` as an AI assistant meets it: a real MCP client finds the sign-in on
 * its own, a person approves it in the browser, and the tools work, in both
 * the current protocol and the one before it.
 */

const CALLBACK = "http://localhost:3118/callback";

/** Keeps what a real assistant would keep, and catches the address it would open. */
function assistant(name = "Test Assistant"): OAuthClientProvider & { opened: URL | null; tokensNow: () => string | undefined } {
	let information: Awaited<ReturnType<OAuthClientProvider["clientInformation"]>>;
	let tokens: Awaited<ReturnType<OAuthClientProvider["tokens"]>>;
	let verifier = "";
	return {
		opened: null,
		redirectUrl: CALLBACK,
		clientMetadata: { client_name: name, redirect_uris: [CALLBACK] },
		state: () => "state-from-the-assistant",
		clientInformation: () => information,
		saveClientInformation: (saved) => { information = saved; },
		tokens: () => tokens,
		saveTokens: (saved) => { tokens = saved; },
		redirectToAuthorization(url) { this.opened = url; },
		saveCodeVerifier: (saved) => { verifier = saved; },
		codeVerifier: () => verifier,
		tokensNow: () => tokens?.access_token,
	};
}

type ToolResult = { isError?: boolean; content: { type: string; text?: string }[] };
const text = (result: unknown) => (result as ToolResult).content[0]!.text!;

test("an assistant connects through the approval page, works, and is disconnected", async ({ page, nav, account, baseURL }) => {
	// `localhost:3118` has nobody listening; the address is what matters.
	await page.route("http://localhost:3118/**", (route) => route.fulfill({ body: "Connected" }));
	const provider = assistant();
	const endpoint = new URL("/mcp", baseURL);

	const transport = new StreamableHTTPClientTransport(endpoint, { authProvider: provider });
	await expect(new Client({ name: "test", version: "1" }).connect(transport)).rejects.toThrow(UnauthorizedError);
	expect(provider.opened!.searchParams.get("resource")).toBe(endpoint.href);

	await nav.open(provider.opened!.pathname + provider.opened!.search);
	await expect(page.getByText("An app that calls itself Test Assistant")).toContainText(account.email);
	await expect(page.getByText("a program on this computer")).toBeVisible();
	expect((await new AxeBuilder({ page }).exclude("input[data-hidden]").analyze()).violations).toEqual([]);
	await page.getByRole("button", { name: "Connect", exact: true }).click();
	await page.waitForURL(`${CALLBACK}**`);
	const answer = new URL(page.url());
	expect(answer.searchParams.get("state")).toBe("state-from-the-assistant");
	await transport.finishAuth(answer.searchParams);

	const code = uniqueCode("B");
	for (const mode of ["legacy", "auto"] as const) {
		const client = new Client({ name: "test", version: "1" }, { versionNegotiation: { mode } });
		await client.connect(new StreamableHTTPClientTransport(endpoint, { authProvider: provider }));
		const { tools } = await client.listTools();
		expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["get_current_timer", "add_entry", "edit_goal"]));
		if (mode === "legacy") {
			expect(JSON.parse(text(await client.callTool({ name: "create_bucket", arguments: { name: "From chat", code } })))).toMatchObject({ code });
		}
		expect(text(await client.callTool({ name: "list_buckets", arguments: {} }))).toContain(code);
		const refused = await client.callTool({ name: "edit_bucket", arguments: { bucket: "no such bucket", name: "x" } });
		expect(refused).toMatchObject({ isError: true });
		await client.close();
	}

	// The token is for `/mcp` and nothing else.
	const elsewhere = await fetch(new URL("/api/user/settings", baseURL), { headers: { Authorization: provider.tokensNow()! } });
	expect(elsewhere.status).toBe(401);

	await nav.open("/settings");
	await expect(page.getByRole("textbox", { name: "Server address" })).toHaveValue(endpoint.href);
	const row = page.getByText("Test Assistant", { exact: true });
	await expect(row).toBeVisible();
	await page.getByRole("button", { name: "Disconnect" }).click();
	await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
	await expect(row).toBeHidden();
	const after = await fetch(endpoint, { method: "POST", headers: { Authorization: `Bearer ${provider.tokensNow()}` } });
	expect(after.status).toBe(401);
});

test("a declined or malformed request gives the app nothing", async ({ page, nav, baseURL }) => {
	await page.route("http://localhost:3118/**", (route) => route.fulfill({ body: "Declined" }));
	const provider = assistant("Declined Assistant");
	const transport = new StreamableHTTPClientTransport(new URL("/mcp", baseURL), { authProvider: provider });
	await expect(new Client({ name: "test", version: "1" }).connect(transport)).rejects.toThrow(UnauthorizedError);
	const path = provider.opened!.pathname + provider.opened!.search;

	await nav.open(path.replace(encodeURIComponent(CALLBACK), encodeURIComponent("https://evil.test/")));
	await expect(page.getByRole("alert")).toContainText("an address it didn't register");
	await expect(page.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);

	await nav.open(path);
	await page.getByRole("link", { name: "Cancel" }).click();
	await page.waitForURL(`${CALLBACK}**`);
	expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied");
});

test.describe("signed out", () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test("signing in comes back to the approval", async ({ page, nav, account, baseURL }) => {
		const provider = assistant();
		const transport = new StreamableHTTPClientTransport(new URL("/mcp", baseURL), { authProvider: provider });
		await expect(new Client({ name: "test", version: "1" }).connect(transport)).rejects.toThrow(UnauthorizedError);

		await nav.open(provider.opened!.pathname + provider.opened!.search);
		await page.getByRole("button", { name: "Sign in" }).click();
		await page.waitForURL("**/login");
		await page.getByLabel("Email").fill(account.email);
		await page.getByLabel("Password", { exact: true }).fill(account.password);
		await page.getByRole("button", { name: "Login" }).click();
		await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeVisible();
	});
});

test("an API key works too, with or without Bearer, and a read-only one cannot write", async ({ page, account, baseURL }) => {
	const created = await page.request.post("/api/user/newApiKey", { data: { name: "read only", permission: "read_only" } });
	const readOnly = ((await created.json()) as { ResponseObject: { Key: string } }).ResponseObject.Key;

	for (const [header, canWrite] of [[account.apiKey, true], [`Bearer ${readOnly}`, false]] as const) {
		const client = new Client({ name: "test", version: "1" });
		await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", baseURL), { requestInit: { headers: { Authorization: header } } }));
		const names = (await client.listTools()).tools.map((tool) => tool.name);
		expect(names).toContain("search_entries");
		expect(names.includes("start_timer")).toBe(canWrite);
		await client.close();
	}
});

test("a session cookie alone does not open /mcp", async ({ page }) => {
	const response = await page.request.post("/mcp", { data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
	expect(response.status()).toBe(401);
	expect(response.headers()["www-authenticate"]).toContain("/.well-known/oauth-protected-resource");
});
