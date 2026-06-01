import { useRoute } from "vue-router";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const route = useRoute();

	const entryId = Number(route.params.id);
	if (!(entryId > 0)) {
		return null;
	}

	const container = event.context.container;
	const entryService = container.resolve("entryService");

	return await entryService.getEntryViewModelById(entryId, user.id);
});
