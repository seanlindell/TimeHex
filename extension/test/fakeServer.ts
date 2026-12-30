import { vi } from "vitest";
import type { CurrentFlow } from "../lib/api";
import { BUILT_FOR_API_VERSION } from "../lib/version";
import { flow } from "./helpers";

type Call = { method: string; path: string; body: unknown; authorization: string | null };

/**
 * A stand-in for a TimeHex server at `fetch`: just enough of the API for the
 * extension's library code, recording every call.
 */
export function fakeServer(options: { flow?: CurrentFlow } = {}) {
	const calls: Call[] = [];
	const state = {
		/** What `GET /api/user/settings` answers; a server older than the clock setting sends no `ClockFormat`. */
		settings: {} as Record<string, unknown>,
		/** What `GET /api/version` answers; null for a server from before versioning. */
		version: { ApiVersion: BUILT_FOR_API_VERSION, MinimumClientApiVersion: 1 } as null | { ApiVersion: number; MinimumClientApiVersion: number },
		healthy: true,
		flow: options.flow ?? flow({ IsRunning: false, StartTime: null, TimeBucketId: null, Tags: [] }),
		nextStart: 1_800_001_000,
		percentage: 10,
		triggers: [] as Array<Record<string, unknown>>,
		refuseNextEdit: null as null | "conflict",
	};

	const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
	const ok = (responseObject: unknown = null) => json({ Success: true, Message: "ok", ResponseObject: responseObject });

	const fetchMock = vi.fn(async (input: string, init: RequestInit = {}) => {
		const url = new URL(input);
		const method = init.method ?? "GET";
		const body = init.body == null ? undefined : JSON.parse(String(init.body));
		const headers = init.headers as Record<string, string>;
		calls.push({ method, path: url.pathname, body, authorization: headers.Authorization ?? null });

		if (headers.Authorization === "revoked") return json({ statusMessage: "Unauthorized" }, 401);

		switch (`${method} ${url.pathname}`) {
			case "GET /api/health":
				return state.healthy ? json({ Status: "ok" }) : json({ statusMessage: "Not found" }, 404);
			case "GET /api/version":
				return state.version == null ? json({ statusMessage: "Not found" }, 404) : json(state.version);
			case "GET /api/flow/current":
				return json({ ...state.flow, ServerTime: 1_800_002_000 });
			case "GET /api/goal/progress":
				return json([]);
			case "GET /api/composite/percentage":
				return json({ percentage: state.percentage });
			case "GET /api/bucket/all":
				return json([{ Id: 3, Name: "Leisure", Code: "LSR", Color: "#22c55e", Deleted: false }]);
			case "GET /api/tag/all":
				return json([]);
			case "GET /api/user/timezone":
				return json({ TimezoneId: 1, TimezoneName: "America/New_York" });
			case "GET /api/user/settings":
				return json(state.settings);
			case "POST /api/flow/new": {
				const expected = (body as { expectedStartTime?: number | null }).expectedStartTime;
				if (expected !== undefined && expected !== (state.flow.IsRunning ? state.flow.StartTime : null)) {
					return json({ Success: false, Message: "changed", ResponseObject: null });
				}
				state.flow = flow({
					StartTime: state.nextStart++,
					TimeBucketId: (body as { timeBucketId: number }).timeBucketId,
					Tags: (body as { newTags?: number[] }).newTags ?? [],
				});
				return ok();
			}
			case "POST /api/flow/stop":
				state.flow = flow({ IsRunning: false, StartTime: null, TimeBucketId: null, Tags: [] });
				return ok();
			case "POST /api/flow/add-tag":
				state.flow = { ...state.flow, Tags: [...state.flow.Tags, (body as { tagId: number }).tagId] };
				return ok();
			case "GET /api/trigger/all":
				return json(state.triggers);
			case "POST /api/trigger/create": {
				const input = body as { id: string; name: string; enabled: boolean; definition: unknown };
				const trigger = { Id: input.id, Name: input.name, Enabled: input.enabled, Position: state.triggers.length, Definition: input.definition, CreatedAt: 1, UpdatedAt: 1 };
				state.triggers.push(trigger);
				return ok({ Trigger: trigger, Refusal: null });
			}
			case "POST /api/trigger/edit": {
				const input = body as { id: string; name?: string };
				const index = state.triggers.findIndex((trigger) => trigger.Id === input.id);
				if (state.refuseNextEdit === "conflict") {
					state.refuseNextEdit = null;
					const current = { ...state.triggers[index], Name: "Changed elsewhere", UpdatedAt: 99 };
					state.triggers[index] = current;
					return json({ Success: false, Message: "conflict", ResponseObject: { Trigger: current, Refusal: "conflict" } });
				}
				const updated = { ...state.triggers[index], Name: input.name, UpdatedAt: Number(state.triggers[index]!.UpdatedAt) + 1 };
				state.triggers[index] = updated;
				return ok({ Trigger: updated, Refusal: null });
			}
			case "POST /api/trigger/delete":
				state.triggers = state.triggers.filter((trigger) => trigger.Id !== (body as { id: string }).id);
				return ok();
			case "POST /api/trigger/reorder": {
				const ids = (body as { ids: string[] }).ids;
				state.triggers = ids.map((id, position) => ({ ...state.triggers.find((trigger) => trigger.Id === id), Position: position }));
				return ok();
			}
			case "POST /api/user/deleteApiKey":
				return ok();
			default:
				return json({ statusMessage: "Not found" }, 404);
		}
	});

	vi.stubGlobal("fetch", fetchMock);
	return { calls, state, fetchMock };
}
