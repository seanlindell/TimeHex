import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const requestedFormat = getQuery(event).format;
	const format = requestedFormat == null || requestedFormat === ""
		? "json"
		: String(requestedFormat).toLowerCase();

	if (format !== "json" && format !== "csv") {
		throw createError({
			statusCode: 400,
			statusMessage: "format must be either json or csv",
		});
	}

	const dataExportService = event.context.container.resolve("dataExportService");
	const rateLimitService = event.context.container.resolve("rateLimitService");
	const limit = await rateLimitService.consume("dataExport", String(user.id));
	if (!limit.Allowed) {
		setResponseHeader(event, "Retry-After", limit.RetryAfterSeconds);
		throw createError({ statusCode: 429, statusMessage: "Too many data exports. Please try again later." });
	}

	const data = await dataExportService.getDataExport(user.id);
	const date = data.ExportedAt.slice(0, 10);

	if (format === "json") {
		const payload = JSON.stringify(data);
		setResponseHeaders(event, {
			"Content-Type": "application/json; charset=utf-8",
			"Content-Disposition": `attachment; filename="timehex-export-${date}.json"`,
			"Cache-Control": "no-store",
			"X-Content-Type-Options": "nosniff",
		});
		return payload;
	}

	const archive = await dataExportService.getCsvZip(data);
	setResponseHeaders(event, {
		"Content-Type": "application/zip",
		"Content-Disposition": `attachment; filename="timehex-export-${date}-csv.zip"`,
		"Cache-Control": "no-store",
		"X-Content-Type-Options": "nosniff",
	});
	return archive;
});
