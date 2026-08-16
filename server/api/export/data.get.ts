import { strToU8, zipSync } from "fflate";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const format = String(getQuery(event).format ?? "json").toLowerCase();

	if (format !== "json" && format !== "csv") {
		throw createError({
			statusCode: 400,
			statusMessage: "format must be either json or csv",
		});
	}

	const dataExportService = event.context.container.resolve("dataExportService");
	const data = await dataExportService.getDataExport(user.id);
	const date = data.ExportedAt.slice(0, 10);

	if (format === "json") {
		setResponseHeaders(event, {
			"Content-Type": "application/json; charset=utf-8",
			"Content-Disposition": `attachment; filename="timehex-export-${date}.json"`,
		});
		return JSON.stringify(data, null, 2);
	}

	const files = dataExportService.getCsvFiles(data);
	const zipFiles = Object.fromEntries(
		Object.entries(files).map(([filename, contents]) => [filename, strToU8(contents)]),
	);

	setResponseHeaders(event, {
		"Content-Type": "application/zip",
		"Content-Disposition": `attachment; filename="timehex-export-${date}-csv.zip"`,
	});
	return zipSync(zipFiles, { level: 6 });
});
