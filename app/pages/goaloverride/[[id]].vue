<template>
	<div v-if="!loading">
		<div class="m-4">
			<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<h1 class="text-2xl">{{ formState.id ? "Edit Goal Override" : "Create Goal Override" }}</h1>
				<p class="text-sm text-muted">
					A goal override replaces the goal's normal minimum/maximum for a single day.
				</p>

				<div class="md:flex md:flex-wrap md:gap-20">
					<div class="space-y-8">
						<UFormField label="Goal" name="timeGoalId" size="xl">
							<USelect v-model="formState.timeGoalId" :items="goalOptions" value-key="Id" label-key="Name" class="md:w-100 w-full" />
						</UFormField>
						<UFormField label="Date" name="date" size="xl">
							<UPopover>
								<UButton class="cursor-pointer" :label="formattedDate" size="xl" color="neutral" variant="subtle" icon="i-lucide-calendar" />
								<template #content>
									<div class="w-[min(20rem,calc(100vw-1rem))] p-3 sm:p-5">
										<!-- @vue-ignore -->
										<UCalendar v-model="calendarDate" />
									</div>
								</template>
							</UPopover>
						</UFormField>
						<UFormField label="Reason" name="reason" size="xl">
							<UInput v-model="formState.reason" placeholder="Why this day is different" class="md:w-100 w-full" />
						</UFormField>
					</div>
					<div class="space-y-8 md:mt-0 mt-4">
						<UFormField label="Duration Limits for the Day" name="durationLimits" size="xl">
							<div class="my-4 flex flex-col gap-2">
								<div class="flex gap-1 items-center">
									<div class="font-bold text-center">Min:</div>
									<InputDuration v-if="formState.minimum !== null" v-model="formState.minimum" type="number" />
									<UButton v-if="formState.minimum === null" class="p-3 cursor-pointer" size="xl" icon="i-lucide-plus" aria-label="Set a minimum" @click="() => { formState.minimum = 0 }" />
									<UButton v-if="formState.minimum !== null" class="p-3 cursor-pointer" color="error" icon="i-lucide-x" size="xl" aria-label="Remove the minimum" @click="() => { formState.minimum = null }" />
								</div>
								<div class="flex gap-1 items-center">
									<div class="font-bold text-center">Max:</div>
									<InputDuration v-if="formState.maximum !== null" v-model="formState.maximum" type="number" />
									<UButton v-if="formState.maximum === null" class="p-3 cursor-pointer" size="xl" icon="i-lucide-plus" aria-label="Set a maximum" @click="() => { formState.maximum = 0 }" />
									<UButton v-if="formState.maximum !== null" class="p-3 cursor-pointer" color="error" icon="i-lucide-x" size="xl" aria-label="Remove the maximum" @click="() => { formState.maximum = null }" />
								</div>
							</div>
						</UFormField>
					</div>
				</div>

				<div class="flex justify-between">
					<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
					<ConfirmationPopup v-if="formState.id" :title="'Delete Goal Override'" :body="'Are you sure you want to delete this goal override?'" @confirm="async () => await deleteOverride()">
						<UButton :disabled="submitting" size="xl" class="cursor-pointer" color="error">Delete</UButton>
					</ConfirmationPopup>
				</div>
			</UForm>
		</div>
	</div>
	<h1 v-else class="sr-only">Loading Goal Override</h1>
</template>

<script setup lang="ts">
import { CalendarDate } from "@internationalized/date";
import { DateTime } from "luxon";
import type { Goal } from "~~/shared/types/service/Goal";
import isIsoDate from "~~/shared/utils/isIsoDate";
import type { GoalOverride } from "~~/shared/types/service/GoalOverride";
import type { EditGoalView } from "~~/shared/types/view/EditGoalView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { FormError, FormSubmitEvent } from "@nuxt/ui";

const { now, whenLoaded, todayDateString, timezone } = useAccountTimezone();
const loading = ref(true);
const submitting = ref(false);

const { run, notifyError } = useApi();

const route = useRoute();
const returnFromForm = useFormReturn();

useHead({
	title: () => (route.params.id ? "Edit Goal Override" : "Create Goal Override"),
});

const goalOptions = ref<{ Id: number; Name: string }[]>([]);

const formState = reactive<{
	id: number | undefined;
	timeGoalId: number | undefined;
	date: string;
	minimum: number | null;
	maximum: number | null;
	reason: string;
}>({
	id: undefined,
	timeGoalId: undefined,
	date: "",
	minimum: null,
	maximum: null,
	reason: "",
});

// Bridges the form's ISO date string to the UCalendar's CalendarDate model.
// The date is a calendar date, so it is read and written in UTC, which skips no
// day: in the browser's own zone a date that zone skipped (Pacific/Apia,
// December 30, 2011) would show and select as the next one while the form
// still saved the original.
const calendarDate = computed({
	get: () => {
		const dt = DateTime.fromISO(formState.date, { zone: "utc" });
		const fallback = now();
		const { year, month, day } = dt.isValid ? dt : fallback;
		return new CalendarDate(year, month, day);
	},
	set: (value: CalendarDate) => {
		formState.date = DateTime.fromObject({ year: value.year, month: value.month, day: value.day }, { zone: "utc" }).toISODate() ?? "";
	},
});

const formattedDate = computed(() => {
	const dt = DateTime.fromISO(formState.date, { zone: "utc" });
	return dt.isValid ? dt.toLocaleString(DateTime.DATE_MED) : "Select a date";
});

type Schema = typeof formState

function validate(state: Partial<Schema>): FormError[] {
	const errors = [];
	if (!state.timeGoalId) errors.push({ name: "timeGoalId", message: "Required" });
	if (!state.date) errors.push({ name: "date", message: "Required" });
	if (!state.reason?.trim()) errors.push({ name: "reason", message: "Required" });
	if (state.minimum != null && state.maximum != null && state.minimum > state.maximum)
		errors.push({ name: "durationLimits", message: "Min must not exceed max" });
	return errors;
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	if (submitting.value) return;
	const response = await run(async () => {
		if (!event.data.id) {
			return await $fetch<IActionResult<string | null>>("/api/goaloverride/create", {
				method: "POST",
				body: {
					timeGoalId: event.data.timeGoalId,
					date: event.data.date,
					minimum: event.data.minimum,
					maximum: event.data.maximum,
					reason: event.data.reason,
				},
			});
		}
		return await $fetch<IActionResult<string | null>>("/api/goaloverride/edit", {
			method: "POST",
			body: {
				id: event.data.id,
				timeGoalId: event.data.timeGoalId,
				date: event.data.date,
				minimum: event.data.minimum,
				maximum: event.data.maximum,
				reason: event.data.reason,
			},
		});
	}, { pending: submitting, errorTitle: "Couldn't save goal override" });

	if (response?.Success) {
		submitting.value = true;
		await returnFromForm(`/day/${event.data.date}`);
	} else if (response != null) {
		notifyError(response.ResponseObject ?? "Please try again.", "Couldn't save goal override");
	}
}

async function deleteOverride() {
	if (submitting.value) return;
	const response = await run(
		() => $fetch<IActionResult<string | null>>("/api/goaloverride/delete", {
			method: "POST",
			body: {
				id: formState.id,
			},
		}),
		{ pending: submitting, errorTitle: "Couldn't delete goal override" }
	);

	if (response?.Success) {
		submitting.value = true;
		await returnFromForm(`/day/${formState.date}`);
	} else if (response != null) {
		notifyError(response.ResponseObject ?? "Please try again.", "Couldn't delete goal override");
	}
}

/**
 * The goals an override for `date` can apply to.
 *
 * Editing a goal versions it, and the server accepts an override only on the
 * version that scored its day. It lists those versions for any date, by the
 * same rule it checks on save: a past day's may be older than the current
 * goals (an edit may even have changed their code), and today's and later
 * days' are the current goals.
 */
async function goalsForDate(date: string): Promise<{ Id: number; Name: string }[]> {
	if (!isIsoDate(date)) return [];
	const goals = await $fetch<Goal[]>("/api/goaloverride/goals", { query: { date } });
	return goals.map((goal) => ({ Id: goal.Id, Name: goal.Name }));
}

// Picking another date can change which versions are on offer; a selection
// that is not among them would only be refused on save.
const optionsReady = ref(false);
watch(() => formState.date, async (date) => {
	if (!optionsReady.value) return;
	const options = await run(() => goalsForDate(date), { errorTitle: "Couldn't load goals" });
	if (options == null || date !== formState.date) return;
	goalOptions.value = options;
	if (!options.some((goal) => goal.Id === formState.timeGoalId)) formState.timeGoalId = undefined;
});

onMounted(() => run(async () => {
	if (!route.params.id) {
		// Prefilled by the Day Summary gear icon; both fall back to sane defaults.
		const goalIdParam = Number(route.query.goalId);
		if (goalIdParam > 0) formState.timeGoalId = goalIdParam;

		const dateParam = route.query.date?.toString() ?? "";
		if (isIsoDate(dateParam)) {
			formState.date = dateParam;
		} else {
			await whenLoaded();
			if (timezone.value == null) throw new Error("The account's time zone did not load");
			formState.date = todayDateString.value;
		}
		goalOptions.value = await goalsForDate(formState.date);
		if (!goalOptions.value.some((goal) => goal.Id === formState.timeGoalId)) formState.timeGoalId = undefined;
		optionsReady.value = true;
		return;
	}

	const currentOverride = await $fetch<GoalOverride | null>(`/api/goaloverride/${route.params.id}`);
	if (currentOverride == null) {
		navigateTo("/dashboard");
		return;
	}

	formState.id = currentOverride.Id;
	formState.timeGoalId = currentOverride.TimeGoalId;
	formState.date = currentOverride.Date;
	formState.minimum = currentOverride.Minimum;
	formState.maximum = currentOverride.Maximum;
	formState.reason = currentOverride.Reason;
	goalOptions.value = await goalsForDate(formState.date);

	// The override may point at a goal version that is no longer active (goal
	// edits create a new goal id), so make sure it still appears as an option.
	if (!goalOptions.value.some((goal) => goal.Id === currentOverride.TimeGoalId)) {
		const overrideGoal = await $fetch<EditGoalView | null>(`/api/goal/${currentOverride.TimeGoalId}`);
		if (overrideGoal != null) {
			goalOptions.value.push({ Id: overrideGoal.Id, Name: overrideGoal.Name });
		}
	}
	optionsReady.value = true;
}, { pending: loading, errorTitle: "Couldn't load goal override" }));
</script>

<style scoped></style>
