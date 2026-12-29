/** How long to wait for the session before letting the server open the dashboard instead. */
const SESSION_TIMEOUT_MS = 5000;

/**
 * What the login and signup forms share: keeping what was typed early, when
 * the form can be sent, whether it is busy, and opening the dashboard once the
 * server has signed the person in.
 */
export function useSignInForm() {
	const { fetch: refreshSession, loggedIn } = useUserSession();
	const router = useRouter();

	/**
	 * What a field already holds when the page hydrates. The server's form can
	 * be typed or autofilled into before that, and Vue would then empty it.
	 */
	const hydrating = import.meta.client && useNuxtApp().isHydrating === true;
	function typedEarly(name: string): string {
		if (!hydrating) return "";
		return document.querySelector<HTMLInputElement>(`form input[name="${name}"]`)?.value ?? "";
	}

	// Before the page has hydrated, the browser would send the form itself: the
	// page reloads with empty fields, nobody is signed in and nothing says why.
	const ready = ref(false);
	onMounted(() => { ready.value = true; });

	const busy = ref(false);

	async function openDashboard() {
		// Stays on until this page goes away: the form is still on screen while
		// the dashboard loads.
		busy.value = true;
		try {
			// The response set the session cookie, but the client-side session state
			// is still "logged out". Refresh it before navigating through the router,
			// which also applies the base path on a sub-path deployment (#200).
			await Promise.race([
				refreshSession(),
				new Promise<void>((resolve) => { setTimeout(resolve, SESSION_TIMEOUT_MS); }),
			]);
			if (loggedIn.value) {
				await navigateTo("/dashboard");
				return;
			}
			// `refreshSession` reads a failed request as "logged out", and the
			// route guard would then keep the person here without a word. The
			// cookie is set, so load the page from the server, which reads it.
			await navigateTo(router.resolve("/dashboard").href, { external: true });
		} catch (error) {
			busy.value = false;
			throw error;
		}
	}

	return { typedEarly, ready, busy, openDashboard };
}
