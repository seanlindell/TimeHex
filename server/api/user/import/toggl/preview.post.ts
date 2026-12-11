import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { ImportValidationError } from "~/utils/server/imports/toggl";

// Internal account migration workflow, deliberately under the undocumented /api/user/ prefix.
export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    return await withImportSlot(event, user.id, async () => {
        const input = await readImportInput(event, user.id);
        // Refusals carry catalog names and row errors too.
        setResponseHeader(event, "Cache-Control", "no-store");
        try {
            const result = await resolve(event, "importService").preview(user.id, input);
            return new ActionResult(true, "Import preview complete", result);
        } catch (error) {
            if (error instanceof ImportValidationError) return new ActionResult(false, error.message, null);
            throw error;
        }
    });
});
