import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { SaveWidgetInput } from "~/utils/server/services/interfaces/IDashboardWidgetService";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const body = await readBody(event);
	const widgets: SaveWidgetInput[] = Array.isArray(body?.widgets) ? body.widgets : [];

	const dashboardWidgetService = event.context.container.resolve("dashboardWidgetService");

	const result = await dashboardWidgetService.saveDashboardWidgets(user.id, widgets);

	return new ActionResult<null>(result.Success, result.Message, null);
});
