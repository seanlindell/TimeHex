import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
  const user = await authorizeRequest(event);

  const percentageService = event.context.container.resolve("percentageService");

  return await percentageService.getTodayGoalCompletionSeries(user.id);
});
