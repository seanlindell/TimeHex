<template>
	<AuthCard :title="callback ? 'Connection Approved' : 'Connect to TimeHex'">
		<div v-if="request == null" role="alert">
			<UAlert
				title="This link is incomplete"
				icon="i-lucide-triangle-alert"
				description="Open the TimeHex app or extension and choose Sign in again; it opens this page with everything it needs."
				color="error"
				variant="subtle"
			/>
		</div>

		<div v-else-if="callback" class="flex flex-col gap-4">
			<p>Return to TimeHex on this device within five minutes to finish signing in.</p>
			<a :href="callback" class="rounded-md bg-primary py-3 text-center font-semibold text-inverted focus-visible:outline-2 focus-visible:outline-primary">
				Return to TimeHex
			</a>
		</div>

		<div v-else-if="!loggedIn" class="flex flex-col gap-4">
			<p>
				Sign in to <strong>{{ host }}</strong> to connect <strong>{{ request.client }}</strong>. You'll come
				back here afterwards to approve it.
			</p>
			<GoogleSignupButton v-if="request.native && providers.Google" button-text="Continue with Google" :link-url="null" @click="googleSignIn" />
			<UButton v-else size="xl" block class="cursor-pointer" icon="i-lucide-log-in" @click="goToSignIn">Sign in</UButton>
		</div>

		<div v-else-if="failure !== null" role="alert">
			<UAlert title="Couldn't connect to TimeHex" icon="i-lucide-triangle-alert" :description="failure" color="error" variant="subtle" />
		</div>

		<form v-else method="post" class="flex flex-col gap-4" @submit.prevent="approve">
			<p>
				<strong>{{ request.client }}</strong> wants to use your TimeHex account
				<span v-if="user?.email">(<strong>{{ user.email }}</strong>)</span> on <strong>{{ host }}</strong>.
			</p>
			<ul class="list-disc ps-5 space-y-1 text-sm">
				<li>It can see and change your timer, buckets, tags and goals, as this site can.</li>
				<li v-if="!request.native">It can keep your browser triggers in sync with your account.</li>
				<li v-if="!request.native">It never sends TimeHex the pages you visit.</li>
			</ul>
			<p class="text-sm text-muted">
				Only approve this if you started signing in from the {{ request.native ? "TimeHex app" : "extension" }} on this device. It gets its own API key, which you can
				revoke at any time under Settings, API Keys.
			</p>
			<UButton size="xl" block class="cursor-pointer" :loading="submitting" type="submit">Connect</UButton>
			<UButton size="xl" block variant="outline" color="neutral" class="cursor-pointer" to="/dashboard">Cancel</UButton>
		</form>
	</AuthCard>
</template>

<script setup lang="ts">
import { withAppBaseUrl } from "~~/shared/utils/appUrl";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { ClientAuthorizationView } from "~~/shared/types/view/ClientAuthorizationView";

// Native apps receive a fixed callback after approval. The
// extension opens this page with a PKCE
// challenge and a state; approving stores a one-time code for that challenge
// and moves the tab to /connect/done with the code in its fragment, where the
// extension, watching the tab, picks it up and trades it for a key.
//
// The "auth" layout keeps the global middleware from sending a signed-out
// visitor to /login, which would lose this page's query; the page asks them
// to sign in itself and comes back here afterwards (useSignInReturn).
definePageMeta({
	layout: "auth",
});

useHead({ title: "Connect to TimeHex" });

const callback = ref("");
const { providers } = useAuthProviders();
const googleUrl = useSignupTimezoneUrl(withAppBaseUrl("/api/auth/googlestart", useRuntimeConfig().app.baseURL));

function googleSignIn() {
	signInReturn.remember(route.fullPath);
	window.location.assign(googleUrl.value);
}

const route = useRoute();
const router = useRouter();
const { loggedIn, user } = useUserSession();
const signInReturn = useSignInReturn();
const { run } = useApi();

const BASE64URL_32 = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,128}$/;

/** Only a platform selector is accepted. No caller chooses a return URL. */
const request = computed(() => {
	const { challenge, state, client, native } = route.query;
	if (native !== undefined && native !== "android" && native !== "ios") return null;
	if (typeof challenge !== "string" || !BASE64URL_32.test(challenge)) return null;
	if (typeof state !== "string" || !STATE.test(state)) return null;
	const name = typeof client === "string" ? client.trim().slice(0, 100) : "";
	if (native) return { challenge, state, native, client: native === "android" ? "TimeHex for Android" : "TimeHex for iOS" };
	return { challenge, state, native, client: name.length > 0 ? name : "The TimeHex browser extension" };
});

const host = useRequestURL().host;
const submitting = ref(false);
const failure = ref<string | null>(null);

function goToSignIn() {
	signInReturn.remember(route.fullPath);
	return navigateTo("/login");
}

async function approve() {
	const current = request.value;
	if (current == null) return;

	const response = await run(
		() => $fetch<IActionResult<ClientAuthorizationView | null>>("/api/auth/clientauthorize", {
			method: "POST",
			body: { codeChallenge: current.challenge, clientName: current.client },
		}),
		{ pending: submitting, errorTitle: "Couldn't connect to TimeHex" },
	);
	if (!response) return;

	if (!response.Success || response.ResponseObject == null) {
		failure.value = response.Message;
		return;
	}

	const code = response.ResponseObject.Code;
	if (current.native) {
		// Keep codes out of browser history and the extension's watched URL.
		// An explicit tap allows the browser to open an external app. Android
		// targets our package, iOS intercepts the scheme in the active session.
		if (!BASE64URL_32.test(code)) {
			failure.value = "Invalid sign-in code. Please try again.";
			return;
		}
		const query = new URLSearchParams({ code, state: current.state });
		callback.value = current.native === "android"
			? `intent://connect?${query}#Intent;scheme=net.timehex.app;package=net.timehex.app;end`
			: `net.timehex.app://connect?${query}`;
		return;
	}

	// A full load rather than a router push, so every browser reports the new
	// address to the extension's tab listener; `replace`, so Back does not
	// return to an approval that has been spent. The code rides in the
	// fragment, which never reaches a server log.
	const fragment = new URLSearchParams({ code, state: current.state });
	window.location.replace(`${router.resolve("/connect/done").href}#${fragment.toString()}`);
}
</script>
