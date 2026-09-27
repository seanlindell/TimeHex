import authorizeRequest from "~/utils/authorizeRequest";
import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";

export default defineEventHandler(async (event): Promise<SubscriptionView> => {
    const user = await authorizeRequest(event);
    const billingService = event.context.container.resolve("billingService");
    return await billingService.getSubscription(user.id);
});
