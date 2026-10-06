<template>
	<div v-if="!loading">
		<UForm :validate="validate" :state="formState" @submit="onSubmit">
			<CockpitFormShell :title="formState.id ? 'Edit goal override' : 'New goal override'" description="Replaces a goal's normal minimum and maximum for a single day.">
				<UFormField label="Goal" name="timeGoalId">
					<USelect v-model="formState.timeGoalId" :items="goalOptions" value-key="Id" label-key="Name" placeholder="Choose a goal" class="w-full" />
				</UFormField>
				<UFormField label="Date" name="date">
					<UPopover>
						<UButton :label="formattedDate" color="neutral" variant="outline" icon="i-lucide-calendar" class="readout" />
						<template #content>
							<div class="p-3">
								<!-- @vue-ignore -->
								<UCalendar v-model="calendarDate" />
							</div>
						</template>
					</UPopover>
				</UFormField>
				<UFormField label="Reason" name="reason">
					<UInput v-model="formState.reason" placeholder="Why this day is different" class="w-full" />
				</UFormField>
				<UFormField label="Limits for the day" name="durationLimits">
					<div class="panel-raised p-3 flex flex-col gap-3">
						<div class="flex items-center gap-2">
							<span class="readout text-xs text-muted w-7">min</span>
							<InputDuration v-if="formState.minimum !== null" v-model="formState.minimum" type="number" />
							<UButton v-if="formState.minimum === null" size="xs" variant="outline" color="neutral" icon="i-lucide-plus" aria-label="Set a minimum" @click="(formState.minimum = 0)">Set</UButton>
							<UButton v-if="formState.minimum !== null" size="xs" variant="ghost" color="neutral" icon="i-lucide-x" aria-label="Remove the minimum" @click="(formState.minimum = null)" />
						</div>
						<div class="flex items-center gap-2">
							<span class="readout text-xs text-muted w-7">max</span>
							<InputDuration v-if="formState.maximum !== null" v-model="formState.maximum" type="number" />
							<UButton v-if="formState.maximum === null" size="xs" variant="outline" color="neutral" icon="i-lucide-plus" aria-label="Set a maximum" @click="(formState.maximum = 0)">Set</UButton>
							<UButton v-if="formState.maximum !== null" size="xs" variant="ghost" color="neutral" icon="i-lucide-x" aria-label="Remove the maximum" @click="(formState.maximum = null)" />
						</div>
					</div>
				</UFormField>

				<template #actions>
					<UButton :loading="submitting" type="submit">Save</UButton>
					<UButton color="neutral" variant="ghost" @click="router.back()">Cancel</UButton>
				</template>
				<template v-if="formState.id" #danger>
					<ConfirmationPopup :title="'Delete Goal Override'" :body="'Are you sure you want to delete this goal override?'" @confirm="async () => await deleteOverride()">
						<UButton color="error" variant="outline" icon="i-lucide-trash-2">Delete</UButton>
					</ConfirmationPopup>
				</template>
			</CockpitFormShell>
		</UForm>
	</div>
</template>

<script setup lang="ts">
import { CalendarDate } from "@internationalized/date";
import { DateTime } from "luxon";
import type { Goal } from "~~/shared/types/service/Goal";
import type { GoalOverride } from "~~/shared/types/service/GoalOverride";
import type { EditGoalView } from "~~/shared/types/view/EditGoalView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { FormError, FormSubmitEvent } from "@nuxt/ui";

const loading = ref(true);
const submitting = ref(false);

const { run, notifyError } = useApi();

const route = useRoute();
const router = useRouter();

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
const calendarDate = computed({
	get: () => {
		const dt = DateTime.fromISO(formState.date);
		const fallback = DateTime.now();
		const { year, month, day } = dt.isValid ? dt : fallback;
		return new CalendarDate(year, month, day);
	},
	set: (value: CalendarDate) => {
		formState.date = DateTime.fromObject({ year: value.year, month: value.month, day: value.day }).toISODate() ?? "";
	},
});

const formattedDate = computed(() => {
	const dt = DateTime.fromISO(formState.date);
	return dt.isValid ? dt.toFormat("ccc d LLL yyyy") : "Select a date";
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
		router.back();
	} else if (response != null) {
		notifyError(new Error(response.ResponseObject ?? "Please try again."), "Couldn't save goal override");
	}
}

async function deleteOverride() {
	const response = await run(
		() => $fetch<IActionResult<string | null>>("/api/goaloverride/delete", {
			method: "POST",
			body: {
				id: formState.id,
			},
		}),
		{ errorTitle: "Couldn't delete goal override" }
	);

	if (response?.Success) {
		router.back();
	} else if (response != null) {
		notifyError(new Error(response.ResponseObject ?? "Please try again."), "Couldn't delete goal override");
	}
}

onMounted(() => run(async () => {
	const activeGoals = await $fetch<Goal[]>("/api/goal/all");
	goalOptions.value = activeGoals.map((goal) => ({ Id: goal.Id, Name: goal.Name }));

	if (!route.params.id) {
		// Prefilled by the day page's override link; both fall back to sane defaults.
		const goalIdParam = Number(route.query.goalId);
		if (goalIdParam > 0) formState.timeGoalId = goalIdParam;

		const dateParam = route.query.date?.toString() ?? "";
		formState.date = DateTime.fromISO(dateParam).isValid ? dateParam : (DateTime.now().toISODate() ?? "");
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

	// The override may point at a goal version that is no longer active (goal
	// edits create a new goal id), so make sure it still appears as an option.
	if (!goalOptions.value.some((goal) => goal.Id === currentOverride.TimeGoalId)) {
		const overrideGoal = await $fetch<EditGoalView | null>(`/api/goal/${currentOverride.TimeGoalId}`);
		if (overrideGoal != null) {
			goalOptions.value.push({ Id: overrideGoal.Id, Name: overrideGoal.Name });
		}
	}
}, { pending: loading, errorTitle: "Couldn't load goal override" }));
</script>

<style scoped></style>
