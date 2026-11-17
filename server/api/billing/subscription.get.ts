import authorizeRequest from "~/utils/authorizeRequest";
import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";

defineRouteMeta({
	openAPI: {
		tags: [
			"Billing",
		],
		summary: "Get the account's hosted-plan subscription",
		description: "What the billing provider reports for the account, whether a complimentary plan covers it, and the single Entitled answer clients should gate on. On an instance with billing off, every account is entitled and reads as never subscribed.",
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							properties: {
								// Nitro drops `null` from arrays, so a nullable enum is a `oneOf`.
								Status: {
									type: [
										"string",
										"null",
									],
									oneOf: [
										{
											type: "string",
											enum: [
												"trialing",
												"active",
												"past_due",
												"paused",
												"canceled",
											],
										},
										{
											type: "null",
										},
									],
									description: "null = never subscribed",
								},
								PaidThrough: {
									type: [
										"integer",
										"null",
									],
									description: "Epoch ms the account is paid through; kept after cancellation",
								},
								CancelsAt: {
									type: [
										"integer",
										"null",
									],
									description: "Epoch ms a scheduled cancellation takes effect; the status stays active until then",
								},
								ResumesAt: {
									type: [
										"integer",
										"null",
									],
									description: "Epoch ms a paused subscription is scheduled to resume",
								},
								Complimentary: {
									type: "boolean",
									description: "Whether a complimentary plan covers the account right now, whatever Status says",
								},
								ComplimentaryUntil: {
									type: [
										"integer",
										"null",
									],
									description: "Epoch ms the complimentary plan ends; null when it never does or there is none",
								},
								Entitled: {
									type: "boolean",
									description: "Whether the account may use the hosted plan in full: billing is off, a complimentary plan covers it, or the subscription is live or paid up. The field to gate on",
								},
							},
							required: [
								"Status",
								"PaidThrough",
								"CancelsAt",
								"ResumesAt",
								"Complimentary",
								"ComplimentaryUntil",
								"Entitled",
							],
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event): Promise<SubscriptionView> => {
    const user = await authorizeRequest(event);
    const billingService = resolve(event, "billingService");
    return await billingService.getSubscription(user.id);
});
