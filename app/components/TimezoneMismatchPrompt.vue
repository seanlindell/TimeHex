<template>
	<UModal v-model:open="open" title="Update your timezone?" :description="description">
		<template #footer="{ close }">
			<div class="flex justify-end gap-4 w-full">
				<UButton
					size="lg"
					variant="outline"
					color="neutral"
					class="cursor-pointer"
					:disabled="submitting"
					@click="onReject(close)"
				>
					Keep current
				</UButton>
				<UButton
					size="lg"
					color="primary"
					class="cursor-pointer"
					:loading="submitting"
					@click="onAccept(close)"
				>
					Update timezone
				</UButton>
			</div>
		</template>
	</UModal>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import { canonicalTimezoneName } from "~~/shared/utils/timezoneNames";

// Browser timezone the user last declined updating to; we stay quiet until the
// browser reports a different one. Scoped per-browser via localStorage.
const DISMISSED_KEY = "timehex.dismissedTimezone";

const { loggedIn } = useUserSession();
const { run } = useApi();
const toast = useToast();

// Shares the app-wide timezone fetch rather than issuing a second identical
// request on every page load.
const { timezoneView, status } = useAccountTimezone();

const open = ref(false);
const submitting = ref(false);
const browserTimezone = ref("");
const savedTimezone = ref<string | null>(null);

const description = computed(
	() =>
		`Your browser's timezone is ${browserTimezone.value}, but your saved timezone is ${savedTimezone.value ?? "not set"}. ` +
		`Update your saved timezone to ${browserTimezone.value}?`,
);

onMounted(() => {
	if (!loggedIn.value) return;

	const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
	if (!detected) return;
	browserTimezone.value = detected;

	// The shared fetch may already have resolved (from the SSR payload) or may
	// still be in flight, so decide once it settles either way. A failure stays
	// silent — this is a background check, not something the user asked for.
	let checked = false;
	watch(
		status,
		(value) => {
			if (checked || value === "idle" || value === "pending") return;
			checked = true;
			promptIfMismatched(detected);
		},
		{ immediate: true },
	);
});

function promptIfMismatched(detected: string) {
	const timezone = timezoneView.value;
	if (!timezone) return;

	savedTimezone.value = timezone.TimezoneName;

	// Browser already matches the saved timezone — nothing to prompt. Clear any
	// stale dismissal so a future change starts fresh.
	if (timezone.TimezoneName && canonicalTimezoneName(timezone.TimezoneName) === canonicalTimezoneName(detected)) {
		clearDismissed();
		return;
	}

	// Stay quiet until the browser reports a different zone.
	const dismissed = getDismissed();
	if (dismissed && canonicalTimezoneName(dismissed) === canonicalTimezoneName(detected)) return;

	open.value = true;
}

function getDismissed(): string | null {
	try {
		return localStorage.getItem(DISMISSED_KEY);
	} catch {
		return null;
	}
}

function setDismissed(value: string) {
	try {
		localStorage.setItem(DISMISSED_KEY, value);
	} catch {
		// Ignore storage failures (private mode, quota); worst case we ask again later.
	}
}

function clearDismissed() {
	try {
		localStorage.removeItem(DISMISSED_KEY);
	} catch {
		// Ignore storage failures.
	}
}

async function onAccept(close: () => void) {
	const response = await run(
		() =>
			$fetch<IActionResult<null>>("/api/user/timezone", {
				method: "POST",
				body: { timezoneName: browserTimezone.value },
			}),
		{ pending: submitting, errorTitle: "Couldn't update timezone" },
	);

	if (!response) return;

	if (!response.Success) {
		toast.add({ title: "Couldn't update timezone", description: response.Message, color: "error" });
		return;
	}

	clearDismissed();
	savedTimezone.value = browserTimezone.value;
	toast.add({
		title: "Timezone updated",
		description: `Your saved timezone is now ${browserTimezone.value}.`,
		color: "success",
	});
	close();

	// Reload so timezone-dependent views (calendar, day records) reflect the change.
	reloadNuxtApp();
}

function onReject(close: () => void) {
	setDismissed(browserTimezone.value);
	close();
}
</script>
