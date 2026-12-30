# AI assistants (MCP)

TimeHex has a [Model Context Protocol](https://modelcontextprotocol.io) server
at `/mcp`. Connect ChatGPT, Claude, Gemini, Cursor or any other assistant that
supports MCP over HTTP, and you can ask it "how long did I read last week?" or
"start a work timer". It is part of the server, so a self-hosted instance has
it too, with nothing to configure.

## Connecting

The address is your server's, followed by `/mcp`:
`https://timehex.net/mcp` on the hosted service. **Settings → AI Assistants**
shows it, with every app you have connected.

**With a sign-in (every assistant that supports it).** Add the address as a
connector or MCP server and leave any key or client ID empty. The assistant
opens TimeHex, where you choose *Read and change* or *Read only*. In ChatGPT,
custom connectors need developer mode, and dynamic registration if it asks how
to register.

**With an API key (command-line tools and scripts).** Create a key under
**Settings → API Access** and send it as the `Authorization` header, bare or
after `Bearer`. For example:

```bash
claude mcp add --transport http timehex https://timehex.net/mcp --header "Authorization: Bearer <key>"
```

```toml
# ~/.codex/config.toml
[mcp_servers.timehex]
url = "https://timehex.net/mcp"
bearer_token_env_var = "TIMEHEX_API_KEY"
```

```json
// ~/.gemini/settings.json
{ "mcpServers": { "timehex": { "httpUrl": "https://timehex.net/mcp", "headers": { "Authorization": "Bearer <key>" } } } }
```

## What it can do

| Reads | Changes |
|---|---|
| `get_current_timer` | `start_timer` (switches when one is running) |
| `list_buckets`, `list_tags`, `list_goals` | `stop_timer` |
| `search_entries` | `add_entry` |
| `get_time_by_bucket` | `create_bucket`, `edit_bucket` |
| `get_goal_progress` | `create_tag`, `edit_tag` |
| | `create_goal`, `edit_goal` |

A read-only connection or key is not offered the second column. No tool
deletes anything, edits an existing entry, or reaches account settings.

## Self-hosting

- ChatGPT and Claude on the web and on phones connect from their own servers,
  so yours has to be reachable from the internet over HTTPS. A tool that runs
  on your computer only needs to reach it from there.
- Behind a reverse proxy, pass the original `Host` (or `X-Forwarded-Host`) and
  `X-Forwarded-Proto`. The sign-in compares the address the assistant was given
  with the one the request arrived at; without them it is told an `http://`
  address and refuses.
- The sign-in needs TimeHex at the root of its domain, because clients look for
  `/.well-known/oauth-authorization-server` there. Under a sub-path
  (`NUXT_APP_BASE_URL`), use an API key.

## How it is built

- `server/routes/mcp.ts` hands each request to the official SDK
  (`@modelcontextprotocol/server`), which serves the 2026-07-28 protocol and
  the 2025 ones without sessions.
- `server/utils/mcpTools.ts` declares the tools: names, descriptions, inputs.
  `McpService` does the work through the same services the REST API uses. It
  takes and returns codes, local times and readable durations, because a model
  handles IDs and epoch seconds badly.
- `server/utils/mcpAuth.ts` accepts an API key or an OAuth token, never the
  session cookie.
- `server/middleware/01.mcpCors.ts` lets an assistant that runs in a web page
  call `/mcp`, `/oauth/register`, `/oauth/token` and the metadata from any
  origin, without cookies. The approval stays same-origin.
- `OAuthService` is the OAuth 2.1 server: `/oauth/register`,
  `/oauth/authorize` (a page), `/oauth/token`, and the metadata under
  `/.well-known/`. Access tokens last an hour and open `/mcp` only. Refresh
  tokens rotate and lapse after 90 days unused.
- Clients register dynamically (RFC 7591), which every client we know of
  supports. The protocol now prefers client ID metadata documents; they are
  not supported yet, since they make the server fetch an address a stranger
  chose.
