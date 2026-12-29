<template>
	<div v-if="loadState === 'ready'">
		<div>
			<UForm :validate="validate" :state="formState" class="max-w-3xl" @submit="onSubmit">
				<h1 class="display text-3xl md:text-4xl text-highlighted">{{ formState.id ? "Edit Entry" : "Create Entry" }}</h1>

				<div class="panel p-5 sm:p-7 mt-6 space-y-6">
					<div class="flex flex-wrap items-end gap-x-6 gap-y-3">
						<UFormField label="Bucket" name="bucket" size="xl" class="w-full sm:flex-1">
							<USelect v-model="formState.timeBucketId" :items="buckets" value-key="Id" label-key="Name" class="w-full" />
						</UFormField>
						<UCheckbox v-model="includeDeletedBuckets" size="xl" label="Include Deleted Buckets" class="sm:pb-2.5" />
					</div>
					<UFormField label="Description" name="description" size="xl">
						<UInput v-model="formState.description" class="w-full" />
					</UFormField>
					<div class="flex flex-wrap items-start gap-x-8 gap-y-6">
						<UFormField label="Start Time" name="startTime" size="xl">
							<InputTimestamp v-model="formState.startTime" v-model:invalid="startInvalid" />
						</UFormField>
						<UFormField label="End Time" name="endTime" size="xl">
							<InputTimestamp v-model="formState.endTime" v-model:invalid="endInvalid" />
						</UFormField>
					</div>
					<p class="flex items-baseline gap-2" aria-live="polite">
						<span class="text-muted">Duration:</span> <span class="display text-2xl text-highlighted tabular-nums">{{ (invalidTimes ? null : entryLength) ?? "—" }}</span>
					</p>
					<UFormField v-if="availableTags.length > 0" label="Tags" name="tags" size="xl">
						<USelect v-model="formState.tags" :multiple="true" :items="availableTags" value-key="Id" label-key="Name" class="w-full" />
						<div v-if="formState.tags.length" class="flex gap-2 mt-3 flex-wrap">
							<span
								v-for="tag in formState.tags"
								:key="tag"
								class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-base font-semibold leading-none"
								:style="{ color: getTagValue(tag)?.Color, backgroundColor: `color-mix(in oklab, ${getTagValue(tag)?.Color ?? 'gray'} 13%, transparent)` }"
							><Icon name="i-lucide-tag" aria-hidden="true" />{{ getTagValue(tag)?.Name ?? "" }}</span>
						</div>
					</UFormField>

					<div class="flex items-center justify-between gap-3 pt-5 border-t border-default">
						<div class="flex gap-3">
							<UButton :loading="submitting" :disabled="writing || invalidTimes" size="xl" class="cursor-pointer" type="submit">Save</UButton>
							<UButton :disabled="writing" size="xl" color="neutral" variant="outline" class="cursor-pointer" @click="leave">Cancel</UButton>
						</div>
						<ConfirmationPopup :title="'Delete Entry'" :body="'Are you sure you want to delete this entry?'" @confirm="async () => await deleteEntry()">
							<UButton v-if="isExistingEntry" :disabled="writing" size="xl" class="cursor-pointer" color="error" variant="outline" icon="i-lucide-trash-2">Delete</UButton>
						</ConfirmationPopup>
					</div>
				</div>
			</UForm>
		</div>
	</div>
	<div v-else-if="loadState === 'missing'" class="space-y-4">
		<h1 class="display text-3xl md:text-4xl text-highlighted">Entry not found</h1>
		<UButton to="/entryquery" variant="subtle" color="neutral">Back to entry query</UButton>
	</div>
	<div v-else-if="loadState === 'skipped'" class="space-y-4">
		<h1 class="display text-3xl md:text-4xl text-highlighted">Create Entry</h1>
		<div role="alert" class="text-error">
			That date was skipped when your time zone changed, so no entry can be logged on it.
		</div>
		<UButton size="xl" color="neutral" variant="subtle" class="cursor-pointer" @click="leave">Back</UButton>
	</div>
	<div v-else-if="loadState === 'error'" class="space-y-4">
		<h1 class="display text-3xl md:text-4xl text-highlighted">{{ isExistingEntry ? 'Edit Entry' : 'Create Entry' }}</h1>
		<div role="alert" class="text-error">
			<template v-if="isExistingEntry">Couldn't load entry.</template>
			<template v-else>Couldn't work out the day for this entry: the day's entries, the timer or your account's time zone didn't load.</template>
		</div>
		<UButton size="xl" class="cursor-pointer" @click="load">Retry</UButton>
	</div>
	<h1 v-else class="sr-only">Loading Entry</h1>
</template>

<script lang="ts" setup>
import type { FormError, FormSubmitEvent } from '@nuxt/ui';
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { DayBoundsView } from "~~/shared/types/view/DayBoundsView";
import type { EntryView } from "~~/shared/types/view/EntryView";
import type { EditEntryView } from "~~/shared/types/view/EditEntryView";
import type { IActionResult } from '~~/shared/types/view/interfaces/IActionResult';
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import { MAX_ENTRY_END_AHEAD_SECONDS, editableDuration, entryIntervalProblem } from "~~/shared/utils/entryBounds";
import { sameIdSet } from "~~/shared/utils/sameIdSet";

const loadState = ref<"loading" | "ready" | "missing" | "skipped" | "error">("loading");
const submitting = ref(false);
// From a Save or Delete until the form has left, or the write has failed. A
// Cancel in between would leave first, and the write's own leave would then
// go back a second page.
const writing = ref(false);

const { run, notifyError } = useApi();

const includeDeletedBuckets = ref(false);
watch(includeDeletedBuckets, (newValue: boolean) => {
	if (newValue == true || loadState.value !== "ready") return;
	const bucket = activeBuckets.value.find((bucket) => bucket.Id === formState.timeBucketId);

	if (bucket == undefined) {
		formState.timeBucketId = undefined;
	}
});

const buckets = computed(() => {
	if (includeDeletedBuckets.value) {
		return activeBuckets.value.concat(deletedBuckets.value);
	}
	else {
		return activeBuckets.value;
	}
});

const activeBuckets = ref<Bucket[]>([]);
const deletedBuckets = ref<Bucket[]>([]);
const availableTags = ref<Tag[]>([]);

const route = useRoute();
const returnFromForm = useFormReturn();

const isExistingEntry = computed(() => route.params.id != undefined && route.params.id != null && route.params.id !== "");

useHead({
	title: () => (loadState.value === "missing" ? "Entry not found" : isExistingEntry.value ? "Edit Entry" : "Create Entry"),
});

// `?date=yyyy-MM-dd`: the day page's "Add entry" opens the form on that day.
const requestedDate = computed(() => (isExistingEntry.value ? null : requestedDay(route.query.date)));

const { timezone, refresh: refreshTimezone } = useAccountTimezone();

// The times an existing entry was loaded with: the server holds an edit to the
// entry bounds only when it moves the entry, and so does the form.
const loadedTimes = ref<{ startTime: number; endTime: number } | null>(null);
// The rest of the entry as loaded. A save sends only the fields changed since,
// each with the value it replaces, so an edit made on another device in the
// meantime is neither put back (a field this form did not touch) nor silently
// overwritten (one it did: the server refuses the save).
let loadedEntry: { description: string; timeBucketId: number | undefined; tags: number[] } | null = null;

const formState = reactive<{
	id: number | undefined;
	startTime: number;
	endTime: number;
	description: string | undefined;
	timeBucketId: number | undefined;
	tags: number[];
}>({
	id: undefined,
	startTime: 0,
	endTime: 0,
	description: undefined,
	timeBucketId: undefined,
	tags: []
})

const entryLength = computed(() => describeEntryLength(formState.startTime, formState.endTime));

const startInvalid = ref(false);
const endInvalid = ref(false);
const invalidTimes = computed(() => startInvalid.value || endInvalid.value);

type Schema = typeof formState

function validate(state: Partial<Schema>): FormError[] {
	// Editing keeps the entry's existing (possibly absent) bucket, but a new entry needs one.
	const bucketErrors: FormError[] = !isExistingEntry.value && !state.timeBucketId
		? [{ name: 'bucket', message: 'Required' }]
		: [];
	const errors = validateEntryTimeRange(state, bucketErrors);
	if (errors.length > 0) return errors;

	const moved = loadedTimes.value == null
		|| state.startTime !== loadedTimes.value.startTime
		|| state.endTime !== loadedTimes.value.endTime;
	const longestAllowed = loadedTimes.value == null
		? undefined
		: editableDuration(loadedTimes.value.startTime, loadedTimes.value.endTime);
	const problem = moved
		? entryIntervalProblem(state.startTime, state.endTime, Math.floor(Date.now() / 1000), longestAllowed)
		: null;
	return problem == null ? [] : [{ name: "endTime", message: problem }];
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	if (invalidTimes.value) return;
	if (writing.value) return;
	writing.value = true;
	const response = await run(async () => {
		if (!event.data.id) {
			return await $fetch<IActionResult<number | null>>("/api/entry/create", {
				method: "POST",
				body: {
					timeBucketId: event.data.timeBucketId,
					startTime: event.data.startTime,
					endTime: event.data.endTime,
					description: event.data.description,
					newTags: event.data.tags
				},
			});
		}
		return await $fetch<IActionResult<null>>("/api/entry/edit", {
			method: "POST",
			body: { id: event.data.id, ...changedEntryFields(event.data) },
		});
	}, { pending: submitting, errorTitle: "Couldn't save entry" });

	if (response?.Success) {
		await refreshNuxtData();
		leave();
		return;
	}
	if (response != null) {
		// A refusal (the entry changed elsewhere, or a bound) keeps the form
		// open with the reason, rather than doing nothing.
		notifyError(response.Message || "Please try again.", "Couldn't save entry");
	}
	writing.value = false;
}

/**
 * The body of an edit: each field changed since the form loaded, with the
 * value it was loaded with as `expected…`. A metadata-only edit sends no times,
 * so it cannot put back times changed elsewhere since (or be refused for
 * them). Changing either time sends both, the pair the form validated, rather
 * than one the server would pair with a stored value nobody checked.
 */
function changedEntryFields(data: Schema): Record<string, unknown> {
	const body: Record<string, unknown> = {};
	const times = loadedTimes.value;
	if (times == null || data.startTime !== times.startTime || data.endTime !== times.endTime) {
		body.startTime = data.startTime;
		body.endTime = data.endTime;
		if (times != null) {
			body.expectedStartTime = times.startTime;
			body.expectedEndTime = times.endTime;
		}
	}
	const loaded = loadedEntry;
	const description = data.description ?? "";
	if (loaded == null || description !== loaded.description) {
		body.description = description;
		if (loaded != null) body.expectedDescription = loaded.description;
	}
	if (data.timeBucketId != null && (loaded == null || data.timeBucketId !== loaded.timeBucketId)) {
		body.timeBucketId = data.timeBucketId;
		if (loaded?.timeBucketId != null) body.expectedTimeBucketId = loaded.timeBucketId;
	}
	if (loaded == null || !sameIdSet(data.tags, loaded.tags)) {
		body.newTags = data.tags;
		if (loaded != null) body.expectedTags = loaded.tags;
	}
	return body;
}

async function deleteEntry() {
	if (writing.value) return;
	writing.value = true;
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/entry/delete", {
			method: "POST",
			body: {
				id: formState.id,
			},
		}),
		{ errorTitle: "Couldn't delete entry" }
	);

	if (response?.Success) {
		leave();
		return;
	}
	writing.value = false;
}

async function load() {
	loadState.value = "loading";
	loadState.value = await run(async () => {
		activeBuckets.value = await $fetch<Bucket[]>("/api/bucket/all");
		deletedBuckets.value = await $fetch<Bucket[]>("/api/bucket/alldeleted");
		availableTags.value = await $fetch<Tag[]>("/api/tag/all");

		if (!isExistingEntry.value) {
			const range = await rangeForNewEntry();
			if (range == null) return "skipped";
			formState.startTime = range.startTime;
			formState.endTime = range.endTime;
			return "ready";
		}

		const existingEntry = await $fetch<EditEntryView | null>(`/api/entry/${route.params.id}`);
		if (existingEntry == null) return "missing";

		formState.id = existingEntry.Id;
		formState.startTime = existingEntry.StartTime;
		formState.endTime = existingEntry.EndTime;
		loadedTimes.value = { startTime: existingEntry.StartTime, endTime: existingEntry.EndTime };
		formState.description = existingEntry.Description ?? undefined;
		formState.timeBucketId = existingEntry.TimeBucketId;

		formState.tags = existingEntry.TagIds;
		loadedEntry = {
			description: existingEntry.Description ?? "",
			timeBucketId: existingEntry.TimeBucketId,
			tags: [...existingEntry.TagIds],
		};

		const isBucketDeleted = activeBuckets.value.find((bucket) => bucket.Id === formState.timeBucketId) != undefined ? false : true;
		if (isBucketDeleted) {
			includeDeletedBuckets.value = true;
		}
		return "ready";
	}, { errorTitle: "Couldn't load entry" }) ?? "error";
}
onMounted(load);

/**
 * Where a new entry starts and ends. Reached from a day's page (`?date=`), it
 * lands on that day, after the day's last entry and clear of a running timer
 * (see `newEntryRange`); otherwise it is the hour up to now.
 */
async function rangeForNewEntry(): Promise<{ startTime: number; endTime: number } | null> {
	const now = Math.floor(Date.now() / 1000);
	if (requestedDate.value == null) {
		return { startTime: now - 3600, endTime: now };
	}

	// Refresh the account's current timezone so InputTimestamp formats in it
	// even if the zone changed in another tab or device since this visit loaded.
	// A failed request leaves no zone to use, and Retry asks again.
	await refreshTimezone();
	if (timezone.value == null) throw new Error("The account's time zone did not load");

	// The day's bounds come from the server's timezone history, so historical
	// days, DST transitions and skipped midnights match the day views and reports.
	const bounds = await $fetch<DayBoundsView>("/api/user/day-bounds", { query: { date: requestedDate.value.iso } });
	if (!(bounds.DayStart < bounds.NextDayStart)) return null;

	// The day's list leaves out the running timer, which holds time of its own.
	// The timer is read first: one stopped on another device in between is then
	// either still the limit or, banked, already in the list, never neither.
	const flow = await $fetch<CurrentFlowView>("/api/flow/current");
	// Query the exact interval from `day-bounds` so both share one boundary
	// even if the timezone changes in between, and to avoid a second history read.
	const entries = await $fetch<EntryView[]>("/api/entry/summary", {
		query: { startTime: bounds.DayStart, endTime: bounds.NextDayStart, overlapping: "true" },
	});

	return newEntryRange({
		dayStart: bounds.DayStart,
		dayEnd: bounds.NextDayStart,
		morning: bounds.Morning,
		now,
		entries: entries.map((entry) => ({ startTime: entry.StartTime, endTime: entry.EndTime })),
		runningSince: flow.IsRunning ? flow.StartTime : null,
		latestEnd: now + MAX_ENTRY_END_AHEAD_SECONDS,
	});
}

/**
 * Back to wherever the form was opened from — the list, the day, the query.
 * Opened from a link or a bookmark there is nowhere to go back to inside the
 * app, so it goes to the day the form was for, or to the entry query.
 */
let leaving = false;
function leave() {
	// The form stays on screen until the page it goes to has loaded: a second
	// click there would go back a second page.
	if (leaving) return;
	leaving = true;
	writing.value = true;

	void returnFromForm(requestedDate.value != null ? `/day/${requestedDate.value.iso}` : "/entryquery");
}

function getTagValue(tagId: number | undefined) {
	if (tagId == null) return null;
	return availableTags.value.find((tag) => tag.Id === tagId);
}

</script>

<style></style>
