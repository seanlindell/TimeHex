import { createMcpHandler } from "@modelcontextprotocol/server";
import { authenticateMcpRequest } from "~~/server/utils/mcpAuth";
import { createTimeHexMcpServer } from "~~/server/utils/mcpTools";
import { logServerError } from "~~/shared/server/errorLog";

/**
 * TimeHex's MCP server: the tools an AI assistant can use on an account
 * (docs/mcp.md). One address for every protocol revision; the SDK serves
 * 2026-07-28 and the 2025 ones that came before it from the same definitions.
 * It keeps no sessions, so any instance can answer any request.
 */
export default defineEventHandler(async (event) => {
	const { user, permission } = await authenticateMcpRequest(event);
	const service = resolve(event, "mcpService");

	const handler = createMcpHandler(
		() => createTimeHexMcpServer(service, user.id, permission),
		{ onerror: (error) => logServerError("MCP request failed", error, event) },
	);

	// Built by hand rather than from the Node stream, so the body goes through
	// the size cap in `00.bodyLimit.ts`.
	const body = event.method === "POST" ? await readRawBody(event) : undefined;
	return await handler.fetch(new Request(getOAuthUrls(event).Resource, {
		method: event.method,
		headers: event.headers,
		body: body ?? null,
	}));
});
