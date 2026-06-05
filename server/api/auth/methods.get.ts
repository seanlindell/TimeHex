import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    const userService = event.context.container.resolve("userService");

    return await userService.getLoginMethods(user.id);
});
