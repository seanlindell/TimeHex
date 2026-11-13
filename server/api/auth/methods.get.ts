import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    const userService = resolve(event, "userService");

    return await userService.getLoginMethods(user.id);
});
