<template>
	<section class="flex flex-col gap-4" aria-labelledby="account-heading">
		<h2 id="account-heading" class="text-lg font-semibold">Account</h2>

		<div v-if="outcome" role="status" :class="outcome.ok ? 'alert-info' : 'alert-error'">
			{{ outcome.ok ? "Connected. Your timer, goals and synced triggers are here now." : outcome.message }}
		</div>

		<template v-if="account">
			<div v-if="mismatch" role="alert" class="alert-error">{{ mismatch }}</div>
			<div class="card flex flex-col gap-2">
				<p class="text-sm">Signed in to <strong>{{ serverDisplayName(account.server) }}</strong></p>
				<p class="muted text-sm">
					{{ account.keyId == null ? "With an API key you pasted." : `As “${account.clientName}”: an API key you can revoke in TimeHex under Settings, API Keys.` }}
				</p>
				<button type="button" class="btn-danger self-start" :disabled="busy" @click="doSignOut">
					<LogOut class="size-4" aria-hidden="true" />Sign out
				</button>
				<p class="muted text-xs">Signing out removes this browser's key and its copy of your synced triggers. Triggers kept only in this browser stay.</p>
			</div>
		</template>

		<template v-else>
			<form class="card flex flex-col gap-3" @submit.prevent="signIn">
				<div>
					<label class="label" :for="`${id}-server`">TimeHex server</label>
					<input :id="`${id}-server`" v-model="server" class="field" autocomplete="url" spellcheck="false" >
					<p class="muted mt-1 text-xs">Self-hosting? Enter your server's address, like timehex.example.com.</p>
				</div>
				<button type="submit" class="btn-primary self-start" :disabled="busy">
					<LogIn class="size-4" aria-hidden="true" />{{ pending ? "Start again" : "Sign in with your browser" }}
				</button>
				<p class="muted text-xs">Opens TimeHex in a tab. Sign in there as you usually do (password, Google or Apple) and approve the extension.</p>
			</form>

			<form v-if="pending" class="card flex flex-col gap-3" @submit.prevent="useCode">
				<p class="text-sm">Waiting for you to approve the extension at <strong>{{ serverDisplayName(pending.server) }}</strong>.</p>
				<div>
					<label class="label" :for="`${id}-code`">Or paste the sign-in code the page shows</label>
					<input :id="`${id}-code`" v-model="code" class="field font-mono" autocomplete="off" spellcheck="false" >
				</div>
				<div class="flex gap-2">
					<button type="submit" class="btn-primary" :disabled="busy || code.trim().length === 0">Use code</button>
					<button type="button" class="btn-outline" @click="cancel">Cancel</button>
				</div>
			</form>

			<details class="card text-sm">
				<summary class="cursor-pointer font-medium">Use an API key instead</summary>
				<form class="mt-3 flex flex-col gap-3" @submit.prevent="useKey">
					<p class="muted text-xs">Create one in TimeHex under Settings, API Keys, with edit access.</p>
					<div>
						<label class="label" :for="`${id}-key`">API key</label>
						<input :id="`${id}-key`" v-model="apiKey" class="field font-mono" type="password" autocomplete="off" >
					</div>
					<button type="submit" class="btn-outline self-start" :disabled="busy || apiKey.trim().length === 0">Sign in with key</button>
				</form>
			</details>
		</template>

		<div v-if="error" role="alert" class="alert-error">{{ error }}</div>
	</section>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, useId } from "vue";
import { LogIn, LogOut } from "@lucide/vue";
import { cancelConnect, ConnectError, connectWithApiKey, finishConnectWithCode, signOut, startConnect } from "../lib/connect";
import { isConnectRequestLive, type ConnectRequest } from "../lib/pkce";
import { DEFAULT_SERVER, serverDisplayName } from "../lib/server";
import { readCache, refreshCache } from "../lib/account";
import { accountItem, cacheItem, connectOutcomeItem, pendingConnectItem, type Account } from "../lib/storage";

const id = useId();
const account = ref<Account | null>(null);
/** Why the server signed in to and this extension don't fit, while they don't. */
const mismatch = ref<string | null>(null);
const pending = ref<ConnectRequest | null>(null);
const outcome = ref<{ ok: boolean; message: string } | null>(null);
const server = ref(DEFAULT_SERVER);
const code = ref("");
const apiKey = ref("");
const busy = ref(false);
const error = ref<string | null>(null);

async function load() {
	account.value = await accountItem.getValue();
	await loadMismatch();
	const request = await pendingConnectItem.getValue();
	pending.value = isConnectRequestLive(request) ? request : null;
	if (pending.value) server.value = pending.value.server;
	const last = await connectOutcomeItem.getValue();
	if (last != null && Date.now() - last.at < 5 * 60_000) outcome.value = last;
}

async function loadMismatch() {
	mismatch.value = account.value == null ? null : (await readCache(account.value)).mismatch;
}

async function run(work: () => Promise<unknown>) {
	busy.value = true;
	error.value = null;
	outcome.value = null;
	try {
		await work();
	} catch (caught) {
		error.value = caught instanceof ConnectError ? caught.message : "That didn't work. Try again.";
	} finally {
		busy.value = false;
		await load();
	}
}

const signIn = () => run(() => startConnect(server.value));
const useCode = () => run(async () => {
	await finishConnectWithCode(code.value);
	code.value = "";
	outcome.value = { ok: true, message: "Connected" };
});
const useKey = () => run(async () => {
	await connectWithApiKey(server.value, apiKey.value);
	apiKey.value = "";
});
const cancel = () => run(cancelConnect);
const doSignOut = () => run(signOut);

const unwatch: Array<() => void> = [];
onMounted(async () => {
	await load();
	unwatch.push(accountItem.watch(() => void load()));
	unwatch.push(cacheItem.watch(() => void loadMismatch()));
	unwatch.push(pendingConnectItem.watch(() => void load()));
	unwatch.push(connectOutcomeItem.watch(() => void load()));
	void refreshCache({ version: true });
});
onUnmounted(() => unwatch.forEach((stop) => stop()));
</script>
