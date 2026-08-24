import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
    const currentLoggedInUser = await authorizeRequest(event);

    const userService = event.context.container.resolve("userService");
    const databaseUser = await userService.getUserById(currentLoggedInUser.id);

    if (databaseUser == null) {
        return new ActionResult<null>(false, "User not found", null);
    }

    if (databaseUser.GoogleId == null) {
        return new ActionResult<null>(true, "Google account already unlinked", null);
    }

    if (databaseUser.Password == null && databaseUser.AppleId == null) {
        return new ActionResult<null>(false, "Cannot unlink only login method", null);
    }

    const unlinked = await userService.unlinkGoogleAccount(currentLoggedInUser.id);
    if (!unlinked) {
        return new ActionResult<null>(false, "Google account could not be unlinked", null);
    }

    return new ActionResult<null>(true, "Google account unlinked", null);
});
