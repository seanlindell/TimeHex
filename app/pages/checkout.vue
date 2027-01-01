<template>
	<div class="w-full max-w-xl mx-auto px-4 sm:px-6 py-12 md:py-16 space-y-6">
		<h1 class="text-4xl font-bold">Checkout</h1>

		<p v-if="!billing.ClientToken">Subscriptions aren't available on this server.</p>
		<p v-else-if="!transactionId">There is no checkout to open here. Start one from your account settings.</p>
		<template v-else>
			<div v-if="state === 'failed'" role="alert">
				<UAlert
					title="Checkout Error"
					icon="i-lucide-triangle-alert"
					description="The checkout couldn't be opened. You haven't been charged. Go back to settings and try again."
					color="error"
					variant="subtle"
				/>
			</div>
			<p v-else role="status">{{ STATUS_TEXT[state] }}</p>
			<p v-if="billing.Sandbox" class="text-sm text-warning">This server uses Paddle's sandbox, so no money moves.</p>
		</template>

		<div class="flex flex-wrap gap-3">
			<UButton v-if="state === 'closed'" size="xl" class="cursor-pointer" @click="reopen">Open checkout again</UButton>
			<!-- A full page load, like the one that led here: it leaves Paddle's script behind. -->
			<UButton :href="`${baseURL}settings#subscription`" external size="xl" color="neutral" variant="outline">Back to settings</UButton>
		</div>
	</div>
</template>

<script setup lang="ts">
// Where a Paddle checkout opens (#133). Paddle.js opens the transaction named
// by `_ptxn` in the address by itself, which is what Paddle asks of an
// account's default payment link, so this page is that link too: Paddle's own
// emails send customers here, signed in or not. It is a page of its own so that
// a third-party script never runs beside the rest of the app.
definePageMeta({
	layout: "public",
});

useSeoMeta({ title: "Checkout · TimeHex", robots: "noindex" });

type PaddleEvent = { name?: string };
type PaddleJs = {
	Environment: { set: (environment: "sandbox") => void };
	Initialize: (options: {
		token: string;
		checkout: { settings: { displayMode: "overlay"; theme: "light" | "dark"; allowLogout: boolean; successUrl: string } };
		eventCallback: (event: PaddleEvent) => void;
	}) => void;
	Checkout: { open: (options: { transactionId: string }) => void };
};

// Paddle asks for its script to be loaded from its own CDN, never bundled.
const PADDLE_JS = "https://cdn.paddle.com/paddle/v2/paddle.js";

const STATUS_TEXT = {
	opening: "Opening the checkout…",
	open: "Complete your payment in the checkout window.",
	completed: "Payment received. Taking you back to your settings…",
	closed: "The checkout is closed.",
};

const { billing } = useBillingConfig();
const { baseURL } = useRuntimeConfig().app;
const colorMode = useColorMode();
const route = useRoute();

const transactionId = computed(() => (typeof route.query._ptxn === "string" ? route.query._ptxn : ""));
const state = ref<keyof typeof STATUS_TEXT | "failed">("opening");

const paddle = () => (window as unknown as { Paddle?: PaddleJs }).Paddle;

function onPaddleEvent(event: PaddleEvent) {
	if (event.name === "checkout.loaded") state.value = "open";
	else if (event.name === "checkout.completed") state.value = "completed";
	else if (event.name === "checkout.error") state.value = "failed";
	else if (event.name === "checkout.closed" && state.value !== "completed") state.value = "closed";
}

function loadPaddle(): Promise<void> {
	return new Promise((resolve, reject) => {
		const script = document.createElement("script");
		script.src = PADDLE_JS;
		script.onload = () => resolve();
		script.onerror = () => reject(new Error("Paddle.js did not load"));
		document.head.append(script);
	});
}

async function start(token: string) {
	try {
		await loadPaddle();
		const paddleJs = paddle()!;
		if (billing.value.Sandbox) paddleJs.Environment.set("sandbox");
		// Opens the checkout for `_ptxn`.
		paddleJs.Initialize({
			token,
			checkout: {
				settings: {
					displayMode: "overlay",
					theme: colorMode.value === "dark" ? "dark" : "light",
					// The transaction belongs to the account's own customer.
					allowLogout: false,
					successUrl: new URL(`${baseURL}settings?checkout=complete`, window.location.origin).href,
				},
			},
			eventCallback: onPaddleEvent,
		});
	} catch {
		state.value = "failed";
	}
}

// `Initialize` may run once per page, and only in the browser. The token is
// there already when the server rendered this page.
let started = false;
onMounted(() => {
	watch(() => billing.value.ClientToken, (token) => {
		if (!token || !transactionId.value || started) return;
		started = true;
		start(token);
	}, { immediate: true });
});

// The header and footer links navigate inside the app, which would take
// Paddle's script along. Once it has been loaded, they load a page instead.
const router = useRouter();
onBeforeRouteLeave((to) => {
	if (!started) return;
	window.location.assign(router.resolve(to).href);
	return false;
});

function reopen() {
	state.value = "opening";
	paddle()?.Checkout.open({ transactionId: transactionId.value });
}
</script>
