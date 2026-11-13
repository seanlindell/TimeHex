export default defineEventHandler(async (event) => {
	const timezoneService = resolve(event, "timezoneService");

	return await timezoneService.getAllTimezones();
});
