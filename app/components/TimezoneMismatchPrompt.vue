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
import type { UserTimezoneView } from "~~/shared/types/view/UserTimezoneView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

// Browser timezone the user last declined updating to; we stay quiet until the
// browser reports a different one. Scoped per-browser via localStorage.
const DISMISSED_KEY = "timehex.dismissedTimezone";

const { loggedIn } = useUserSession();
const { run } = useApi();
const toast = useToast();

const open = ref(false);
const submitting = ref(false);
const browserTimezone = ref("");
const savedTimezone = ref<string | null>(null);

const description = computed(
	() =>
		`Your browser's timezone is ${browserTimezone.value}, but your saved timezone is ${savedTimezone.value ?? "not set"}. ` +
		`Update your saved timezone to ${browserTimezone.value}?`,
);

onMounted(async () => {
	if (!loggedIn.value) return;

	const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
	if (!detected) return;
	browserTimezone.value = detected;

	// Background check — stay silent if it fails (don't toast on every load).
	let timezone: UserTimezoneView | null;
	try {
		timezone = await $fetch<UserTimezoneView | null>("/api/user/timezone");
	} catch {
		return;
	}
	if (!timezone) return;

	savedTimezone.value = timezone.TimezoneName;

	// Browser already matches the saved timezone — nothing to prompt. Clear any
	// stale dismissal so a future change starts fresh.
	if (timezone.TimezoneName === detected) {
		clearDismissed();
		return;
	}

	// The user already declined this exact browser timezone — stay quiet until it
	// changes to a different one.
	if (getDismissed() === detected) return;

	open.value = true;
});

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
