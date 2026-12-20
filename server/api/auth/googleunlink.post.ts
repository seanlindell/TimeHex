import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
    const currentLoggedInUser = await authorizeRequest(event);

    const userService = resolve(event, "userService");
    const outcome = await userService.unlinkGoogleAccount(currentLoggedInUser.id);

    switch (outcome) {
        case "unlinked":
            return new ActionResult<null>(true, "Google account unlinked", null);
        case "already_unlinked":
            return new ActionResult<null>(true, "Google account already unlinked", null);
        case "only_method":
            return new ActionResult<null>(false, "Cannot unlink only login method", null);
        case "not_found":
            return new ActionResult<null>(false, "User not found", null);
    }
});
