import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

// Unlink Sign in with Apple from the authenticated account. Returning an
// ActionResult lets both the web settings page and native clients use it.
export default defineEventHandler(async (event) => {
	const currentLoggedInUser = await authorizeRequest(event);

	const userService = event.context.container.resolve("userService");
	const databaseUser = await userService.getUserById(currentLoggedInUser.id);

	if (databaseUser == null) {
		return new ActionResult<null>(false, "User not found", null);
	}

	if (databaseUser.AppleId == null) {
		return new ActionResult<null>(true, "Apple account already unlinked", null);
	}

	if (databaseUser.Password == null && databaseUser.GoogleId == null) {
		return new ActionResult<null>(false, "Cannot unlink only login method", null);
	}

	const unlinked = await userService.unlinkAppleAccount(currentLoggedInUser.id);
	if (!unlinked) {
		return new ActionResult<null>(false, "Apple account could not be unlinked", null);
	}

	return new ActionResult<null>(true, "Apple account unlinked", null);
});
