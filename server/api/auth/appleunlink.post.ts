import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

// Unlink Sign in with Apple from the authenticated account. A POST returning
// an ActionResult (rather than googleunlink's redirect) so native clients can
// call it with their device token.
export default defineEventHandler(async (event) => {
	const currentLoggedInUser = await authorizeRequest(event);

	const userService = event.context.container.resolve("userService");
	const databaseUser = await userService.getUserById(currentLoggedInUser.id);

	if (databaseUser == null) {
		return new ActionResult<null>(false, "User not found", null);
	}

	if (databaseUser.Password == null && databaseUser.GoogleId == null) {
		return new ActionResult<null>(false, "Cannot unlink only login method", null);
	}

	if (databaseUser.AppleId != null) {
		await userService.unlinkAppleAccount(currentLoggedInUser.id);
	}

	return new ActionResult<null>(true, "Apple account unlinked", null);
});
