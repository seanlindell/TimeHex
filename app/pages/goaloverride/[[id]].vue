<template>
	<div v-if="!loading">
		<UForm :validate="validate" :state="formState" @submit="onSubmit">
			<FormShell :title="formState.id ? 'Edit goal override' : 'New goal override'" description="Replaces a goal's normal minimum and maximum for a single day.">
				<UFormField label="Goal" name="timeGoalId">
					<USelect v-model="formState.timeGoalId" :items="goalOptions" value-key="Id" label-key="Name" placeholder="Choose a goal" />
				</UFormField>
				<UFormField label="Date" name="date">
					<UPopover>
						<UButton class="cursor-pointer" :label="formattedDate" color="neutral" variant="outline" icon="i-lucide-calendar" />
						<template #content>
							<div class="p-3">
								<!-- @vue-ignore -->
								<UCalendar v-model="calendarDate" />
							</div>
						</template>
					</UPopover>
				</UFormField>
				<UFormField label="Reason" name="reason">
					<UInput v-model="formState.reason" placeholder="Why this day is different" />
				</UFormField>
				<UFormField label="Range for the day" name="durationLimits" help="A minimum, a maximum, or both.">
					<div class="flex flex-col gap-3">
						<div class="flex items-center gap-2">
							<span class="w-8 text-xs text-muted">Min</span>
							<InputDuration v-if="formState.minimum !== null" v-model="formState.minimum" />
							<UButton v-if="formState.minimum === null" class="cursor-pointer" size="sm" variant="outline" color="neutral" icon="i-lucide-plus" aria-label="Set a minimum" @click="(formState.minimum = 0)" />
							<UButton v-if="formState.minimum !== null" class="cursor-pointer" size="sm" variant="ghost" color="neutral" icon="i-lucide-x" aria-label="Remove the minimum" @click="(formState.minimum = null)" />
						</div>
						<div class="flex items-center gap-2">
							<span class="w-8 text-xs text-muted">Max</span>
							<InputDuration v-if="formState.maximum !== null" v-model="formState.maximum" />
							<UButton v-if="formState.maximum === null" class="cursor-pointer" size="sm" variant="outline" color="neutral" icon="i-lucide-plus" aria-label="Set a maximum" @click="(formState.maximum = 0)" />
							<UButton v-if="formState.maximum !== null" class="cursor-pointer" size="sm" variant="ghost" color="neutral" icon="i-lucide-x" aria-label="Remove the maximum" @click="(formState.maximum = null)" />
						</div>
					</div>
				</UFormField>

				<template #actions>
					<UButton :loading="submitting" class="cursor-pointer" type="submit">Save override</UButton>
					<UButton color="neutral" variant="ghost" class="cursor-pointer" @click="router.back()">Cancel</UButton>
				</template>

				<template v-if="formState.id" #danger>
					<div class="flex flex-wrap items-center justify-between gap-3">
						<p class="text-sm text-muted">Delete this override. The day goes back to the goal's normal range.</p>
						<ConfirmationPopup :title="'Delete goal override'" :body="'Delete this goal override?'" @confirm="async () => await deleteOverride()">
							<UButton class="cursor-pointer" color="error" variant="outline" icon="i-lucide-trash-2">Delete override</UButton>
						</ConfirmationPopup>
					</div>
				</template>
			</FormShell>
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
		// Prefilled by the Today page's link; both fall back to sane defaults.
		const goalIdParam = Number(route.query.goalId);
		if (goalIdParam > 0) formState.timeGoalId = goalIdParam;

		const dateParam = route.query.date?.toString() ?? "";
		formState.date = DateTime.fromISO(dateParam).isValid ? dateParam : (DateTime.now().toISODate() ?? "");
		return;
	}

	const currentOverride = await $fetch<GoalOverride | null>(`/api/goaloverride/${route.params.id}`);
	if (currentOverride == null) {
		navigateTo("/today");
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
