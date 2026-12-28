import authorizeRequest from "~/utils/authorizeRequest";

defineRouteMeta({
	openAPI: {
		tags: [
			"Export",
		],
		summary: "Export all account data as CSV",
		description: "The same data as the JSON export, as a ZIP archive named `timehex-export-<date>.zip` holding one CSV file per table: `settings.csv`, `timezone_history.csv`, `buckets.csv`, `tags.csv`, `entries.csv`, `goals.csv`, `goal_ranges.csv`, `goal_periods.csv`, `goal_overrides.csv`, `dashboard_widgets.csv` (each widget's settings as JSON) and `browser_triggers.csv` (each synced trigger's rule as JSON), plus a `README.txt` describing the columns.\n\nEach file is UTF-8 with a byte-order mark, comma-separated with CRLF line endings, and starts with a header row. Every timestamp appears twice: as Unix seconds (`*_unix`) and as wall-clock time in the account's current time zone (`*_local`, `yyyy-MM-dd HH:mm:ss`). Entries carry their bucket's code and name and their tags' ids and codes (`;`-separated). A text cell beginning with `=`, `+`, `-`, `@`, a tab or a line break, even after leading spaces or invisible characters, is written with a leading apostrophe so a spreadsheet does not run it as a formula; the JSON export carries the text unchanged. A read-only key is enough, and the export stays available whatever the account's subscription state.",
		responses: {
			200: {
				description: "The export, as a ZIP attachment",
				content: {
					"application/zip": {
						schema: {
							type: "string",
							format: "binary",
						},
					},
				},
			},
			429: {
				$ref: "#/components/responses/ExportRateLimited",
			},
			503: {
				$ref: "#/components/responses/ExportBusy",
			},
		},
	},
});

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const dataExportService = resolve(event, "dataExportService");

	return await sendDataExport(event, user, (userId) => dataExportService.getCsvArchive(userId));
});
