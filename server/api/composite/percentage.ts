import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
  const user = await authorizeRequest(event);

  const percentageService = event.context.container.resolve("percentageService");

  const dayPercentage = await percentageService.getTodayPercentage(user.id);

  return {
    percentage: dayPercentage,
  };
});
