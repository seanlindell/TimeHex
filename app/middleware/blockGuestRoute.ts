export default defineNuxtRouteMiddleware((_to, _from) => {
	const { user } = useUserSession();

	if (user.value) {
		return navigateTo("/dashboard");
	}
});
