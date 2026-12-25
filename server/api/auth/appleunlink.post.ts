import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

// Unlink Sign in with Apple from the authenticated account. Returning an
// ActionResult lets both the web settings page and native clients use it.
export default defineEventHandler(async (event) => {
	const currentLoggedInUser = await authorizeRequest(event);

	const userService = resolve(event, "userService");
	const outcome = await userService.unlinkAppleAccount(currentLoggedInUser.id);

	switch (outcome) {
		case "unlinked":
			return new ActionResult<null>(true, "Apple account unlinked", null);
		case "already_unlinked":
			return new ActionResult<null>(true, "Apple account already unlinked", null);
		case "only_method":
			return new ActionResult<null>(false, "Cannot unlink only login method", null);
		case "not_found":
			return new ActionResult<null>(false, "User not found", null);
	}
});
