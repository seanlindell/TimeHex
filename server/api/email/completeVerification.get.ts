import { ActionResult } from "~~/shared/types/view/ActionResult";

defineRouteMeta({
	openAPI: {
		summary: "Verify an email address with the token from the link",
		security: [],
		parameters: [
			{
				name: "token",
				in: "query",
				required: true,
				schema: {
					type: "string",
				},
			},
		],
		responses: {
			200: {
				description: "An ActionResult; check Success.",
				content: {
					"application/json": {
						schema: {
							$ref: "#/components/schemas/ActionResult",
						},
					},
				},
			},
		},
	},
});

export default defineEventHandler(async (event) => {
    const { token } = getQuery(event);

    // Every request is an unauthenticated token lookup; a person clicks their
    // link once or twice (#286, SEC2-4).
    const limit = await resolve(event, "rateLimitService").consume("completeVerificationIp", getClientIp(event));
    if (!limit.Allowed) {
        return new ActionResult<null>(false, "Rate limit exceeded (completeVerificationIp). Please wait a while and try again.", null);
    }

    const emailService = resolve(event, "emailService");

    const result = await emailService.completeVerification(typeof token === "string" ? token : null);

    return new ActionResult<null>(result.Success, result.Message, null);
});
