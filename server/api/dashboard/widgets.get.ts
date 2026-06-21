import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const dashboardWidgetService = event.context.container.resolve("dashboardWidgetService");

	return await dashboardWidgetService.getDashboardWidgets(user.id);
});
