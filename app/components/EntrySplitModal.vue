<template>
	<UModal v-model:open="open" title="Split entry" description="Replaces the entry with two that meet at the split point.">
		<template #body>
			<form :id="formId" class="flex flex-col gap-4" @submit.prevent="split" @keydown.enter="submitFromField">
				<UFormField label="Split at" size="xl" :error="splitError">
					<InputTimestamp v-model:invalid="invalidTime" v-model="splitPoint" />
				</UFormField>

				<div class="text-sm text-muted">{{ entryRange }}</div>
				<div class="text-sm text-muted" aria-live="polite">{{ preview }}</div>
			</form>
		</template>

		<template #footer="{ close }">
			<div class="flex justify-end gap-3 w-full">
				<UButton size="xl" color="neutral" variant="outline" class="cursor-pointer" @click="close">Cancel</UButton>
				<UButton type="submit" :form="formId" size="xl" class="cursor-pointer" :disabled="!canSplit" :loading="pending">Split</UButton>
			</div>
		</template>
	</UModal>
</template>

<script lang="ts" setup>
import { formatClock } from "~~/shared/utils/clockFormat";
import type { EntryView } from "~~/shared/types/view/EntryView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

/**
 * Cuts one entry into two that meet at a chosen moment (`entry/split`), as the
 * iOS app's split sheet does. Only the split point is asked for: both halves
 * keep the entry's bucket, description and tags, and editing one afterwards is
 * how you change it.
 *
 * It works on the entry's stored times, not the Owned* ones the lists show:
 * under `split_time` a day lists only its part of an entry crossing midnight,
 * but the split divides the whole entry.
 */
const props = defineProps<{ entry: EntryView }>();

const open = defineModel<boolean>("open", { required: true });

const { run, notifyError } = useApi();
const { fromSeconds } = useAccountTimezone();
const { hourCycle } = useClockFormat();

const invalidTime = ref(false);
const splitPoint = ref(0);
const pending = ref(false);
// Which opening of the dialog is showing, so an answer that arrives after it
// was closed and opened again leaves the new one alone.
let opening = 0;

watch(open, (isOpen) => {
	if (!isOpen) return;

	opening++;
	splitPoint.value = Math.floor((props.entry.StartTime + props.entry.EndTime) / 2);
}, { immediate: true });

const splitError = computed(() =>
	props.entry.StartTime < splitPoint.value && splitPoint.value < props.entry.EndTime
		? undefined
		: "The split point must be inside the entry.",
);

const canSplit = computed(() => !invalidTime.value && splitError.value == null);

// A stopped timer's entry starts and ends on any second, and the split point is
// held to those seconds, so they are shown whenever there are any.
const showSeconds = computed(() => props.entry.StartTime % 60 !== 0 || props.entry.EndTime % 60 !== 0);

function displayTime(seconds: number) {
	return formatClock(fromSeconds(seconds), hourCycle("h12"), { date: "LLL d, yyyy", seconds: showSeconds.value });
}

const entryRange = computed(() => `The entry runs ${displayTime(props.entry.StartTime)} → ${displayTime(props.entry.EndTime)}.`);

const preview = computed(() => {
	if (!canSplit.value) return "";

	const first = describeEntryLength(props.entry.StartTime, splitPoint.value);
	const second = describeEntryLength(splitPoint.value, props.entry.EndTime);
	return `Becomes ${first} + ${second}, both in ${props.entry.TimeBucketName ?? "the same bucket"}.`;
});

const formId = useId();

/**
 * The date and time segments are not native inputs, so Enter in one would not
 * submit the form by itself. A held key is ignored: the Enter that opened the
 * dialog from the entry's row must not also split it.
 */
function submitFromField(event: KeyboardEvent) {
	if (event.repeat || !(event.target instanceof HTMLElement)) return;
	if (event.target.getAttribute("role") !== "spinbutton") return;

	event.preventDefault();
	void split();
}

async function split() {
	if (!canSplit.value || pending.value) return;

	const submitted = opening;
	const result = await run(() => $fetch<IActionResult<null>>("/api/entry/split", {
		method: "POST",
		body: { id: props.entry.Id, splitTimestamp: splitPoint.value },
	}), { pending, errorTitle: "Couldn't split entry" });

	// The request itself failed: the dialog stays, to try again.
	if (result == null) return;

	if (!result.Success) {
		// The split point was inside the entry as listed, so the entry itself
		// has been moved, split or deleted elsewhere since the list loaded.
		notifyError("The entry has changed since this list loaded. Check it and try again.", "Couldn't split entry");
	}

	if (submitted === opening) open.value = false;
	await refreshNuxtData();
}
</script>
