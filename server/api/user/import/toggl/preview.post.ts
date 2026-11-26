import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { ImportValidationError } from "~/utils/server/imports/toggl";

// Internal account migration workflow, deliberately under the undocumented /api/user/ prefix.
export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    const input = await readImportInput(event, user.id);
    try {
        const result = await resolve(event, "importService").preview(user.id, input);
        setResponseHeader(event, "Cache-Control", "no-store");
        return new ActionResult(true, "Import preview complete", result);
    } catch (error) {
        if (error instanceof ImportValidationError) return new ActionResult(false, error.message, null);
        throw error;
    }
});
