import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const { username, email, timeZoneId, entryFillType, percentage_calculation_type, dayCompletionStyle } = await readBody(event);

	const settingsService = event.context.container.resolve("settingsService");

	const result = await settingsService.updateUserSettings(
		{ id: user.id, username: user.username, email: user.email, emailVerified: user.emailVerified },
		{ username, email, timeZoneId, entryFillType, percentageCalculationType: percentage_calculation_type, dayCompletionStyle },
	);

	if (result.Success) {
		await setUserSession(event, {
			user: {
				id: user.id,
				username: username,
				email: email,
				emailVerified: result.MarkEmailVerified,
				googleId: user.googleId,
			},
			secure: {
				userId: user.id,
			},
			loggedInAt: new Date(),
			loggedIn: true,
			maxAge: 60 * 60 * 24 * 100,
		});
	}

	return new ActionResult<null>(result.Success, result.Message, null);
});
