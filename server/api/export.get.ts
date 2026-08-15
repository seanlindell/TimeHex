import authorizeRequest from "~/utils/authorizeRequest";
import type { DataExportFormat } from "~~/shared/types/view/DataExportView";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const requestedFormat = getQuery(event).format ?? "json";

	if (requestedFormat !== "json" && requestedFormat !== "csv") {
		throw createError({
			statusCode: 400,
			statusMessage: "format must be json or csv",
		});
	}

	const dataExportService =
		event.context.container.resolve("dataExportService");
	const result = await dataExportService.exportData(
		user.id,
		requestedFormat as DataExportFormat,
	);

	setResponseHeaders(event, {
		"Content-Type": result.ContentType,
		"Content-Disposition": `attachment; filename="${result.FileName}"`,
	});

	return result.Content;
});
