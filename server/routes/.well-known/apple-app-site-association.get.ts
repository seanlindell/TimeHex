// Universal-link association for email verification. Keeping this as a Nitro
// route (instead of an extensionless public file) guarantees the JSON content
// type Apple expects when it fetches the association document.
export default defineEventHandler((event) => {
	setHeader(event, "Content-Type", "application/json");
	setHeader(event, "Cache-Control", "public, max-age=3600");

	return {
		applinks: {
			details: [
				{
					appIDs: ["37M9PR6SUF.net.timehex.app"],
					components: [
						{
							"/": "/verifyemail",
							comment: "Open TimeHex email-verification links in the iOS app",
						},
					],
				},
			],
		},
	};
});
