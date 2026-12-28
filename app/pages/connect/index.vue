<template>
	<div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="text-center">
			<h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-primary">Time</span>Hex</h1>
		</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex justify-center gap-3 mt-3">
					<UIcon name="i-lucide-puzzle" size="48" aria-hidden="true" />
				</div>
				<div class="flex justify-center gap-3 mb-6">
					<h2 class="text-3xl font-bold text-center">Connect the Browser Extension</h2>
				</div>

				<div v-if="request == null" role="alert">
					<UAlert
						title="This link is incomplete"
						icon="i-lucide-triangle-alert"
						description="Open the TimeHex extension and choose Sign in again; it opens this page with everything it needs."
						color="error"
						variant="subtle"
					/>
				</div>

				<div v-else-if="!loggedIn" class="flex flex-col gap-4">
					<p>
						Sign in to <strong>{{ host }}</strong> to connect <strong>{{ request.client }}</strong>. You'll come
						back here afterwards to approve it.
					</p>
					<UButton size="xl" block class="cursor-pointer" icon="i-lucide-log-in" @click="goToSignIn">Sign in</UButton>
				</div>

				<div v-else-if="failure !== null" role="alert">
					<UAlert title="Couldn't connect the extension" icon="i-lucide-triangle-alert" :description="failure" color="error" variant="subtle" />
				</div>

				<form v-else method="post" class="flex flex-col gap-4" @submit.prevent="approve">
					<p>
						<strong>{{ request.client }}</strong> wants to use your TimeHex account
						<span v-if="user?.email">(<strong>{{ user.email }}</strong>)</span> on <strong>{{ host }}</strong>.
					</p>
					<ul class="list-disc ps-5 space-y-1 text-sm">
						<li>It can see and change your timer, buckets, tags and goals, as this site can.</li>
						<li>It can keep your browser triggers in sync with your account.</li>
						<li>It never sends TimeHex the pages you visit.</li>
					</ul>
					<p class="text-sm text-muted">
						Only approve this if you just chose Sign in in the extension. It gets its own API key, which you can
						revoke at any time under Settings, API Keys.
					</p>
					<UButton size="xl" block class="cursor-pointer" :loading="submitting" type="submit">Connect</UButton>
					<UButton size="xl" block variant="outline" color="neutral" class="cursor-pointer" to="/dashboard">Cancel</UButton>
				</form>
			</UCard>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { ClientAuthorizationView } from "~~/shared/types/view/ClientAuthorizationView";

// The approval half of the browser extension's sign-in (see
// IClientAuthorizationService). The extension opens this page with a PKCE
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

useHead({ title: "Connect the Browser Extension" });

const route = useRoute();
const router = useRouter();
const { loggedIn, user } = useUserSession();
const signInReturn = useSignInReturn();
const { run } = useApi();

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const STATE = /^[A-Za-z0-9_-]{16,128}$/;

/** The extension's request, or null when the link is missing a part. */
const request = computed(() => {
	const { challenge, state, client } = route.query;
	if (typeof challenge !== "string" || !CHALLENGE.test(challenge)) return null;
	if (typeof state !== "string" || !STATE.test(state)) return null;
	const name = typeof client === "string" ? client.trim().slice(0, 100) : "";
	return { challenge, state, client: name.length > 0 ? name : "The TimeHex browser extension" };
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
		{ pending: submitting, errorTitle: "Couldn't connect the extension" },
	);
	if (!response) return;

	if (!response.Success || response.ResponseObject == null) {
		failure.value = response.Message;
		return;
	}

	// A full load rather than a router push, so every browser reports the new
	// address to the extension's tab listener; `replace`, so Back does not
	// return to an approval that has been spent. The code rides in the
	// fragment, which never reaches a server log.
	const fragment = new URLSearchParams({ code: response.ResponseObject.Code, state: current.state });
	window.location.replace(`${router.resolve("/connect/done").href}#${fragment.toString()}`);
}
</script>
