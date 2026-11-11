import authorizeRequest from "~/utils/authorizeRequest";
import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";

defineRouteMeta({
	openAPI: {
		tags: [
			"Billing",
		],
		summary: "Get the account's hosted-plan subscription",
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
							},
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event): Promise<SubscriptionView> => {
    const user = await authorizeRequest(event);
    const billingService = event.context.container.resolve("billingService");
    return await billingService.getSubscription(user.id);
});
