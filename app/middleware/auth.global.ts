export default defineNuxtRouteMiddleware((to) => {
	// Unknown routes fall through to the 404 page; public and guest/auth pages
	// explicitly opt into the "public" or "auth" layout. Every page on the
	// default layout requires a session, so redirect here before the page or
	// header mounts and fires 401 fetches (ACC-12).
	if (to.matched.length === 0 || to.meta.layout === "public" || to.meta.layout === "auth") {
		return;
	}

	const { loggedIn } = useUserSession();
	if (!loggedIn.value) {
		return navigateTo("/login");
	}
});
