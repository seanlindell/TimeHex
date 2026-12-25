import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Browser Triggers",
		],
		summary: "List the account's synced browser triggers",
		description: "Every trigger the account syncs, in the order the extension runs them (`Position`). Triggers kept in one browser only are not stored here.",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "array",
							items: {
								$ref: "#/components/schemas/BrowserTrigger",
							},
						},
					},
				},
			},
		},
		$global: {
			components: {
				schemas: {
					BrowserTrigger: {
						type: "object",
						properties: {
							Id: {
								type: "string",
								format: "uuid",
								description: "The UUID the creating client chose",
							},
							Name: {
								type: "string",
							},
							Enabled: {
								type: "boolean",
							},
							Position: {
								type: "integer",
								description: "Run and display order, from 0",
							},
							Definition: {
								$ref: "#/components/schemas/TriggerDefinition",
							},
							CreatedAt: {
								type: "integer",
								description: "Epoch milliseconds",
							},
							UpdatedAt: {
								type: "integer",
								description: "Epoch milliseconds. Changes on every edit; send it back as `expectedUpdatedAt` to refuse an edit that would overwrite one made elsewhere.",
							},
						},
					},
					BrowserTriggerSave: {
						type: "object",
						description: "The `ResponseObject` of a create or edit.",
						properties: {
							Trigger: {
								type: [
									"object",
									"null",
								],
								description: "The saved trigger on success; on `exists` or `conflict`, the stored one; otherwise null.",
								oneOf: [
									{
										$ref: "#/components/schemas/BrowserTrigger",
									},
									{
										type: "null",
									},
								],
							},
							Refusal: {
								type: [
									"string",
									"null",
								],
								description: "Null on success. `invalid`: the request or rule is malformed, and `Message` says how. `limit`: the account already syncs 200 triggers. `exists`: a different trigger has that id. `not_found`: no trigger has that id. `conflict`: it changed since `expectedUpdatedAt`.",
								oneOf: [
									{
										type: "string",
										enum: [
											"invalid",
											"limit",
											"exists",
											"not_found",
											"conflict",
										],
									},
									{
										type: "null",
									},
								],
							},
						},
					},
					TriggerDefinition: {
						type: "object",
						description: "The rule. Validated on every write; unknown keys are dropped and defaults filled in.",
						required: [
							"version",
							"event",
							"match",
							"actions",
						],
						properties: {
							version: {
								type: "integer",
								enum: [
									1,
								],
							},
							event: {
								type: "string",
								enum: [
									"open",
									"focus",
									"leave",
									"close",
								],
								description: "`open`: a tab starts loading a matching page from a page that did not match. `focus`: the page in front of you becomes a matching one (a tab or window switch, or a navigation). `leave`: the page in front of you stops being a matching one. `close`: the last tab on a matching page closes or navigates away.",
							},
							match: {
								type: "object",
								required: [
									"include",
								],
								properties: {
									include: {
										type: "array",
										minItems: 1,
										maxItems: 50,
										items: {
											$ref: "#/components/schemas/TriggerUrlPattern",
										},
									},
									exclude: {
										type: "array",
										maxItems: 50,
										items: {
											$ref: "#/components/schemas/TriggerUrlPattern",
										},
									},
								},
							},
							conditions: {
								$ref: "#/components/schemas/TriggerCondition",
								description: "The root condition, a `group`. Omit for none.",
							},
							actions: {
								type: "array",
								minItems: 1,
								maxItems: 10,
								description: "At most one of `startTimer`/`stopTimer`/`restoreTimer`, and at most one of `redirect`/`pause`/`closeTab`, which need the `open` or `focus` event.",
								items: {
									$ref: "#/components/schemas/TriggerAction",
								},
							},
							cooldownMinutes: {
								type: "integer",
								minimum: 0,
								maximum: 1440,
								description: "After firing, the trigger stays quiet this long. Defaults to 0.",
							},
						},
					},
					TriggerUrlPattern: {
						type: "object",
						required: [
							"kind",
							"value",
						],
						properties: {
							kind: {
								type: "string",
								enum: [
									"domain",
									"prefix",
									"contains",
									"wildcard",
									"regex",
								],
								description: "`domain`: the host is this domain or a subdomain. `prefix`/`contains`: the address starts with or contains the text. `wildcard`: the whole address, `*` for any run of characters (without `://`, the address minus its scheme). `regex`: a JavaScript regular expression. Letter case is ignored.",
							},
							value: {
								type: "string",
								description: "At most 500 characters",
							},
						},
					},
					TriggerCondition: {
						type: "object",
						description: "One condition, by `type`. Times of day and weekdays follow the browser's clock; goals and buckets follow the account's day. At most 50 conditions, nested at most 4 groups deep.",
						required: [
							"type",
						],
						properties: {
							type: {
								type: "string",
								enum: [
									"group",
									"timeOfDay",
									"weekday",
									"timerRunning",
									"timerBucket",
									"timerTag",
									"timerDuration",
									"goalStatus",
									"goalProgress",
									"dayCompletion",
									"bucketTime",
								],
							},
							match: {
								type: "string",
								enum: [
									"all",
									"any",
									"none",
								],
								description: "`group`: how its conditions combine",
							},
							conditions: {
								type: "array",
								items: {
									$ref: "#/components/schemas/TriggerCondition",
								},
								description: "`group`",
							},
							from: {
								type: "string",
								description: "`timeOfDay`: HH:MM, inclusive",
							},
							to: {
								type: "string",
								description: "`timeOfDay`: HH:MM, exclusive; earlier than `from` wraps past midnight",
							},
							days: {
								type: "array",
								items: {
									type: "string",
									enum: [
										"monday",
										"tuesday",
										"wednesday",
										"thursday",
										"friday",
										"saturday",
										"sunday",
									],
								},
								description: "`weekday`",
							},
							running: {
								type: "boolean",
								description: "`timerRunning`",
							},
							bucketIds: {
								type: "array",
								items: {
									type: "integer",
								},
								description: "`timerBucket`: the timer runs in one of these",
							},
							tagId: {
								type: "integer",
								description: "`timerTag`",
							},
							scope: {
								type: "string",
								enum: [
									"goal",
									"any",
									"every",
								],
								description: "`goalStatus`: one goal (`goalId`), any of today's goals, or every one of them",
							},
							status: {
								type: "string",
								enum: [
									"complete",
									"incomplete",
									"over",
								],
								description: "`goalStatus`",
							},
							goalId: {
								type: [
									"integer",
									"null",
								],
								description: "`goalStatus` with scope `goal`, and `goalProgress`",
							},
							bucketId: {
								type: "integer",
								description: "`bucketTime`",
							},
							compare: {
								type: "string",
								enum: [
									"atLeast",
									"under",
								],
								description: "`timerDuration`, `goalProgress`, `dayCompletion`, `bucketTime`",
							},
							minutes: {
								type: "integer",
								description: "`timerDuration`, `bucketTime`",
							},
							percent: {
								type: "integer",
								description: "`goalProgress` (of the goal's minimum, or its maximum without one), `dayCompletion`",
							},
						},
					},
					TriggerAction: {
						type: "object",
						description: "One action, by `type`.",
						required: [
							"type",
						],
						properties: {
							type: {
								type: "string",
								enum: [
									"startTimer",
									"stopTimer",
									"restoreTimer",
									"addTag",
									"redirect",
									"pause",
									"closeTab",
									"notify",
								],
								description: "`restoreTimer` goes back to the timer a trigger's `startTimer` replaced, or stops it when none was running, unless the timer has been changed since. `pause` shows the extension's pause page.",
							},
							bucketId: {
								type: "integer",
								description: "`startTimer`",
							},
							tagIds: {
								type: "array",
								items: {
									type: "integer",
								},
								description: "`startTimer`",
							},
							description: {
								type: "string",
								description: "`startTimer`",
							},
							whenRunning: {
								type: "string",
								enum: [
									"switch",
									"keep",
								],
								description: "`startTimer`: switch from a timer running in another bucket (default), or keep it",
							},
							bucketIds: {
								type: "array",
								items: {
									type: "integer",
								},
								description: "`stopTimer`: stop only a timer in one of these; empty stops any",
							},
							tagId: {
								type: "integer",
								description: "`addTag`",
							},
							url: {
								type: "string",
								description: "`redirect`: an http(s) address outside the trigger's own patterns",
							},
							continueMinutes: {
								type: "integer",
								minimum: 0,
								maximum: 240,
								description: "`pause`: offer to continue to the page for this long; 0 offers no way through",
							},
							message: {
								type: "string",
								description: "`notify`",
							},
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	setResponseHeader(event, "Cache-Control", "no-store");
	return await resolve(event, "browserTriggerService").getTriggers(user.id);
});
