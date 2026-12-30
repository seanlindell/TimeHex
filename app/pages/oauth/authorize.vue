<template>
	<AuthCard title="Connect an App">
		<p v-if="status === 'idle' || status === 'pending' || check?.Outcome === 'redirect'" class="text-muted" role="status">Checking the request…</p>

		<div v-else-if="check == null || check.Outcome !== 'ask'" role="alert">
			<UAlert
				title="Couldn't connect the app"
				icon="i-lucide-triangle-alert"
				:description="check?.Outcome === 'refuse' ? check.Message : 'Go back to the app and try connecting again.'"
				color="error"
				variant="subtle"
			/>
		</div>

		<div v-else-if="!loggedIn" class="flex flex-col gap-4">
			<p class="wrap-anywhere">
				Sign in to <strong>{{ host }}</strong> to connect <strong>{{ check.Request.ClientName }}</strong>. You'll come
				back here afterwards to approve it.
			</p>
			<UButton size="xl" block class="cursor-pointer" icon="i-lucide-log-in" @click="goToSignIn">Sign in</UButton>
		</div>

		<form v-else method="post" class="flex flex-col gap-4" @submit.prevent="approve">
			<div v-if="failure !== null" role="alert">
				<UAlert title="Couldn't connect the app" icon="i-lucide-triangle-alert" :description="failure" color="error" variant="subtle" />
			</div>
			<p class="wrap-anywhere">
				An app that calls itself <strong>{{ check.Request.ClientName }}</strong> wants to use your TimeHex account
				<span v-if="user?.email">(<strong>{{ user.email }}</strong>)</span> on <strong>{{ host }}</strong>.
			</p>
			<p class="wrap-anywhere rounded-lg border border-default p-3 text-sm">
				Approving sends you to
				<template v-if="check.Request.Destination.Kind === 'website'">the website <strong>{{ check.Request.Destination.Name }}</strong>.</template>
				<template v-else-if="check.Request.Destination.Kind === 'computer'">a program <strong>on this computer</strong>.</template>
				<template v-else>the app on this device that opens <strong>{{ check.Request.Destination.Name }}</strong> links.</template>
				Only continue if that is the app you're connecting.
			</p>
			<UFormField label="What it can do" size="lg">
				<URadioGroup v-model="permission" :items="permissionItems" />
			</UFormField>
			<p class="text-sm text-muted">
				Either way, it can't delete anything or see your account settings. What it reads is sent to the company that
				runs it. You can disconnect it at any time under Settings, AI Assistants.
			</p>
			<UButton size="xl" block class="cursor-pointer" :loading="submitting" type="submit">Connect</UButton>
			<UButton size="xl" block variant="outline" color="neutral" :to="check.Request.CancelUrl" external>Cancel</UButton>
		</form>
	</AuthCard>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { OAuthRequestCheck } from "~/utils/server/services/interfaces/IOAuthService";

// The approval half of connecting an assistant to `/mcp` (IOAuthService). The
// app sends the person here with an OAuth authorization request; approving
// sends them back to it with a one-time code. The app's name is only what it
// calls itself, so the page also says where the answer goes, which the app
// cannot invent.
//
// The "auth" layout, for the reason given in `connect/index.vue`.
definePageMeta({
	layout: "auth",
});

useHead({ title: "Connect an App" });

const route = useRoute();
const { loggedIn, user } = useUserSession();
const signInReturn = useSignInReturn();
const { run } = useApi();
const host = useRequestURL().host;

// From the browser only: the server checks the address the app named against
// the one the request arrived at, which a fetch during rendering, made by the
// server to itself, does not have.
const { data: check, status } = useFetch<OAuthRequestCheck>("/api/auth/oauthrequest", { query: route.query, server: false, lazy: true });

const permission = ref<"read_only" | "edit">("read_only");
const canRequestEdit = computed(() => check.value?.Outcome === "ask" && check.value.Request.CanRequestEdit);
watch(check, (result) => {
	if (result?.Outcome === "redirect") window.location.replace(result.Url);
	if (canRequestEdit.value) permission.value = "edit";
});
const permissionItems = computed(() => [
	...(canRequestEdit.value
		? [{ value: "edit", label: "Read and change", description: "See all of it, start and stop your timer, add entries, and create or edit buckets, tags and goals." }]
		: []),
	{ value: "read_only", label: "Read only", description: "See your timer, entries, buckets, tags and goals." },
]);

const submitting = ref(false);
const failure = ref<string | null>(null);

function goToSignIn() {
	signInReturn.remember(route.fullPath);
	return navigateTo("/login");
}

async function approve() {
	failure.value = null;
	const response = await run(
		() => $fetch<IActionResult<string | null>>("/api/auth/oauthapprove", {
			method: "POST",
			body: { query: route.query, permission: permission.value },
		}),
		{ pending: submitting, errorTitle: "Couldn't connect the app" },
	);
	if (!response) return;
	if (!response.Success || response.ResponseObject == null) {
		failure.value = response.Message;
		return;
	}
	// `replace`, so Back does not return to an approval that has been spent.
	window.location.replace(response.ResponseObject);
}
</script>
