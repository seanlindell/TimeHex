export default defineEventHandler(async (event) => {
	const timezoneService = event.context.container.resolve("timezoneService");

	return await timezoneService.getAllTimezones();
});
