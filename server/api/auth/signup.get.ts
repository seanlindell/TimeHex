defineRouteMeta({
	openAPI: {
		summary: "Get whether the server accepts signups",
		security: [],
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							required: [
								"Enabled",
							],
							properties: {
								Enabled: {
									type: "boolean",
								},
							},
						},
					},
				},
			},
		},
	},
});

// Public capability check for signed-out clients. The POST remains the
// authoritative gate; this endpoint lets native clients avoid presenting an
// account-creation form when self-serve signup is disabled.
export default defineEventHandler(async (event) => ({
	Enabled: await areSignupsOpen(event),
}));
