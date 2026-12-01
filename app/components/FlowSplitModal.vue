<template>
	<UModal v-model:open="open" title="Split timer" description="Saves the time up to the split point as an entry, then keeps the timer running from there.">
		<template #body>
			<div class="flex flex-col gap-4">
				<UFormField label="Split at" size="xl" :error="splitError">
					<InputTimestamp v-model="splitPoint" />
					<div v-if="quickOffsets.length > 0" class="flex flex-wrap gap-2 mt-2">
						<UButton
							v-for="minutes in quickOffsets"
							:key="minutes"
							size="sm"
							color="neutral"
							variant="outline"
							class="cursor-pointer"
							@click="() => { splitPoint = now - minutes * 60 }"
						>{{ minutes }}m ago</UButton>
					</div>
				</UFormField>

				<div class="text-sm text-muted">{{ preview }}</div>

				<div class="text-xs font-semibold uppercase tracking-wide text-muted">Keep tracking as</div>
				<UFormField label="Bucket" size="xl">
					<USelect v-model="bucketId" :items="buckets" value-key="Id" label-key="Name" size="xl" placeholder="Choose a bucket" class="w-full" />
				</UFormField>
				<UFormField label="Description" size="xl">
					<UInput v-model="description" size="xl" placeholder="What are you working on now?" class="w-full" />
				</UFormField>
			</div>
		</template>

		<template #footer="{ close }">
			<div class="flex justify-end gap-3 w-full">
				<UButton size="xl" color="neutral" variant="outline" class="cursor-pointer" @click="close">Cancel</UButton>
				<UButton size="xl" class="cursor-pointer" :disabled="!canSplit" :loading="pending" @click="split">Split</UButton>
			</div>
		</template>
	</UModal>
</template>

<script lang="ts" setup>
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { ShownTimer } from "~/composables/useTimerRefusal";

/**
 * Banks the running timer up to a chosen moment and keeps tracking from there
 * (`flow/split`). The common case is realising you changed task a while ago:
 * the split point goes back to when that happened, the time before it is saved
 * as an entry in the old bucket, and the timer carries on, optionally in a new
 * one. The flow's tags stay on the flow and are copied to the saved entry.
 */
const props = defineProps<{
	flow: CurrentFlowView;
	buckets: Bucket[];
}>();

const emit = defineEmits<{ saved: [] }>();

const open = defineModel<boolean>("open", { required: true });

const { run } = useApi();
const reportRefusal = useTimerRefusal();

// Ticks while the modal is open. Freezing it at the opening instant would make
// "5m ago" mean five minutes before the modal opened, and would reject a split
// point the user picked after opening it as being "in the future".
const now = useNowSeconds(open);
const splitPoint = ref(0);
const bucketId = ref<number | undefined>(undefined);
const description = ref("");
const pending = ref(false);
// The timer the dialog was opened for. Its start goes with the split, so a
// split point chosen for it can't cut a timer started since in another tab or
// on another device.
const opened = ref<ShownTimer>(null);

watch(open, (isOpen) => {
	if (!isOpen) return;

	opened.value = { Id: props.flow.Id, StartTime: props.flow.StartTime };
	splitPoint.value = now.value;
	bucketId.value = props.flow.TimeBucketId ?? undefined;
	description.value = props.flow.Description ?? "";
});

const start = computed(() => props.flow.StartTime ?? now.value);

/** Offsets that cover "I switched a few minutes ago", skipping any before the timer started. */
const quickOffsets = computed(() => [5, 15, 30, 60].filter((minutes) => minutes * 60 < now.value - start.value));

const splitError = computed(() => {
	if (splitPoint.value <= start.value) return "The split point must be after the timer started.";
	if (splitPoint.value > now.value) return "The split point cannot be in the future.";
	return undefined;
});

const canSplit = computed(() => splitError.value == null && bucketId.value != null);

const preview = computed(() => {
	if (splitError.value != null) return "";

	const banked = formatFlowDuration(splitPoint.value * 1000, start.value);
	return `Saves ${banked} as an entry in ${props.flow.TimeBucketName ?? "this bucket"}, then keeps the timer running.`;
});

async function split() {
	if (!canSplit.value || pending.value) return;

	const shown = opened.value;
	const result = await run(() => $fetch<IActionResult<null>>("/api/flow/split", {
		method: "POST",
		body: {
			splitTimestamp: splitPoint.value,
			timeBucketId: bucketId.value,
			// Always sent: the server writes whatever it gets, and an omitted
			// description would blank the continuing timer's.
			description: description.value,
			expectedStartTime: shown?.StartTime ?? null,
		},
	}), { pending, errorTitle: "Couldn't split timer" });

	if (result == null) return;

	if (!result.Success) {
		// The dialog keeps the user's choices; it closes only when the timer it
		// was opened for has gone, since they were made for that one.
		if (await reportRefusal(shown, "Couldn't split timer", result.Message)) open.value = false;
		return;
	}

	open.value = false;
	emit("saved");
}
</script>
