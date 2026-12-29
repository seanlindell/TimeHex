<template>
	<div v-if="loadState === 'ready'" class="@container max-w-4xl">
		<PageHeader :title="formState.id ? 'Edit Goal' : 'Create Goal'" />
		<UForm :validate="validate" :state="formState" class="panel space-y-5 p-4 @min-[36rem]:p-6" @submit="onSubmit">
			<CatalogPreview :code="formState.code" :name="formState.name" :color="formState.color" />
			<div class="grid gap-6 @min-[44rem]:grid-cols-2">
				<div class="space-y-4 min-w-0">
					<UFormField label="Goal Name" name="name" size="xl">
						<UInput v-model="formState.name" class="w-full" />
					</UFormField>
					<UFormField label="Code" name="code" placeholder="3/4 Character Identifier for Goal" size="xl">
						<UInput v-model="formState.code" class="w-full" />
					</UFormField>
					<UFormField label="Color" name="color" size="xl">
						<CatalogColorField v-model="formState.color" />
					</UFormField>
				</div>
				<div class="space-y-5 min-w-0">
					<UFormField label="Weight" name="weight" size="xl" :help="weightHelp">
						<UInputNumber v-model="formState.weight" :step="0.01" :format-options="{ style: 'percent' }" />
					</UFormField>
					<UCheckbox v-model="formState.favorite" size="lg" label="Favorite" />
					<UFormField label="Goal Type" name="goalType" size="xl">
						<URadioGroup v-model="goalType" :items="goalTypeOptions" />
					</UFormField>
				</div>
			</div>
			<div
				class="grid gap-5 border-t border-default pt-5"
				:class="{ '@min-[42rem]:grid-cols-2': limits.length === 1 }"
			>
				<UFormField label="Goal Duration Limits" name="goalDurationLimits" :hint="limits.some(({ range }) => range && (range.Minimum !== null || range.Maximum !== null)) ? 'hh:mm:ss' : undefined" size="xl" :ui="{ labelWrapper: 'justify-start gap-3' }">
					<div class="mt-3 grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,16.5rem),1fr))]">
						<div
							v-for="{ type, range } in limits"
							:key="`${type}-${range?.Id ?? 0}`"
							class="flex flex-col gap-2 rounded-xl bg-(--th-shell) p-3"
							role="group"
							:aria-label="goalTypeLabels[type]"
						>
							<span class="font-bold text-highlighted">{{ goalTypeLabels[type] }}</span>
							<GoalDurationLimit :model-value="range?.Minimum ?? null" limit="minimum" :scope="limits.length > 1 ? goalTypeLabels[type] : undefined" @update:model-value="(value) => setLimit(type, range, { Minimum: value })" />
							<GoalDurationLimit :model-value="range?.Maximum ?? null" limit="maximum" :scope="limits.length > 1 ? goalTypeLabels[type] : undefined" @update:model-value="(value) => setLimit(type, range, { Maximum: value })" />
						</div>
					</div>
				</UFormField>
				<div class="min-w-0 space-y-3">
					<UFormField label="Goal Buckets" name="buckets" size="xl">
						<USelect v-model="formState.buckets" multiple :items="allBuckets" value-key="Id" label-key="Name" class="w-full" />
						<NoBucketsNote v-if="allBuckets.length === 0" />
					</UFormField>
					<div v-if="formState.buckets.length" class="flex gap-2 flex-wrap">
						<BucketCode v-for="bucket in formState.buckets" :key="bucket" :code="getBucketValue(bucket)?.Code ?? ''" :color="getBucketValue(bucket)?.Color ?? 'currentColor'" />
					</div>
					<UCheckbox v-if="deletedBuckets.length > 0" v-model="includeDeletedBuckets" size="xl" label="Include Deleted Buckets" />
				</div>
			</div>

			<div class="flex flex-wrap items-center justify-between gap-3 pt-5 border-t border-default">
				<UButton :loading="submitting" size="lg" class="cursor-pointer" type="submit">Save</UButton>
				<!-- Only a goal that has loaded can be deleted; the create form has nothing to delete. -->
				<ConfirmationPopup v-if="formState.id" :title="'Delete Goal'" :body="`Delete ${storedIdentity?.name} (${storedIdentity?.code})?`" @confirm="async () => await deleteGoal()">
					<UButton :disabled="submitting" size="lg" class="cursor-pointer" color="error" variant="outline" icon="i-lucide-trash-2">Delete</UButton>
				</ConfirmationPopup>
			</div>
		</UForm>
	</div>
	<div v-else-if="loadState === 'missing' || loadState === 'error'" class="space-y-4">
		<h1 class="display text-3xl md:text-4xl text-highlighted">{{ loadState === 'missing' ? 'Goal not found' : "Couldn't load goal" }}</h1>
		<UButton to="/goals" variant="subtle" color="neutral">Back to goals</UButton>
	</div>
	<h1 v-else class="sr-only">Loading Goal</h1>
</template>

<script setup lang="ts">
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { GoalRange } from "~~/shared/types/service/GoalRange";
import type { SettingsView } from "~~/shared/types/view/SettingsView";
import type { EditGoalView } from "~~/shared/types/view/EditGoalView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import type { FormError, FormSubmitEvent } from "@nuxt/ui";
import { isHexColor, normalizeHexColor, randomHexColor } from "~~/shared/utils/color";
import { catalogIdentityErrors, goalWeightError, validateGoalRanges } from "~~/shared/utils/catalogValidation";
import type { CatalogIdentity } from "~~/shared/utils/catalogValidation";

const loadState = ref<"loading" | "ready" | "missing" | "error">("loading");
const submitting = ref(false);

const { run, notifyError } = useApi();

const route = useRoute();
const returnFromForm = useFormReturn();

useHead({
	title: () => (loadState.value === "missing" ? "Goal not found" : route.params.id ? "Edit Goal" : "Create Goal"),
});

const includeDeletedBuckets = ref(false);
watch(includeDeletedBuckets, (newValue: boolean) => {
	if (newValue == true || loadState.value !== "ready") return;

	formState.buckets = formState.buckets.filter((bucket) => activeBuckets.value.find((activeBucket) => activeBucket.Id === bucket));
});

const allBuckets = computed(() => {
	if (includeDeletedBuckets.value) {
		return activeBuckets.value.concat(deletedBuckets.value);
	}
	else {
		return activeBuckets.value;
	}
});

const activeBuckets = ref<Bucket[]>([]);
// Only the deleted buckets this goal already links to: the server refuses to
// add any other, so they are not offered.
const deletedBuckets = ref<Bucket[]>([]);

const goalType = ref("default");
const goalTypeOptions = ref([
	{ value: "alldays", label: "Goal for all days" },
	{ value: "weekend", label: "Separate weekend/weekday goals" },
	{ value: "separate", label: "Separate daily goals" },
]);

const goalTypeLabels = {
	all_days: "Goal",
	weekdays: "Weekday Goal",
	weekends: "Weekend Goal",
	monday: "Monday",
	tuesday: "Tuesday",
	wednesday: "Wednesday",
	thursday: "Thursday",
	friday: "Friday",
	saturday: "Saturday",
	sunday: "Sunday",
};

const daysOfWeek: (
	| "monday"
	| "tuesday"
	| "wednesday"
	| "thursday"
	| "friday"
	| "saturday"
	| "sunday"
)[] = [
	"monday",
	"tuesday",
	"wednesday",
	"thursday",
	"friday",
	"saturday",
	"sunday",
];

const formState = reactive<{
	id: number | undefined;
	name: string | undefined;
	code: string | undefined;
	color: string | undefined;
	weight: number;
	favorite: boolean;
	buckets: number[];
	timeGoalRanges: GoalRange[];
}>({
	id: undefined,
	name: "",
	code: "",
	color: "#FFFFFF",
	weight: 1,
	favorite: false,
	buckets: new Array<number>(),
	timeGoalRanges: new Array<GoalRange>()
})

// The days each goal type sets limits for. A saved goal can lack some of them
// (weekdays only, say): those are shown as days without a limit, and get a
// range of their own only when one is set. Every day keeps its place in the week
// when it does.
const RANGE_TYPES: Record<string, GoalRange["TimeType"][]> = {
	alldays: ["all_days"],
	weekend: ["weekdays", "weekends"],
	separate: daysOfWeek,
};
const limits = computed(() => {
	const ranges = formState.timeGoalRanges;
	const types = RANGE_TYPES[goalType.value] ?? [];
	const missing = types.filter((type) => !ranges.some((range) => range.TimeType === type));
	return [...ranges.map((range) => ({ type: range.TimeType, range })), ...missing.map((type) => ({ type, range: undefined }))]
		.sort((a, b) => types.indexOf(a.type) - types.indexOf(b.type));
});
function setLimit(type: GoalRange["TimeType"], range: GoalRange | undefined, limit: Partial<Pick<GoalRange, "Minimum" | "Maximum">>) {
	if (range) Object.assign(range, limit);
	else formState.timeGoalRanges.push({ Id: 0, TimeGoalId: 0, Minimum: null, Maximum: null, TimeType: type, ...limit });
}

// The signed-in layout's timer guard already loads the account's scoring preference.
const { data: settings } = useNuxtData<SettingsView>("forgotten-timer-settings");
const weightHelp = computed(() => {
	const mode = settings.value?.GoalPercentageCalculationType;
	const weight = formState.weight;
	if (!mode || goalWeightError(weight)) return "How much this goal counts toward the day's score, next to your other goals.";

	const percent = weight.toLocaleString("en-US", { style: "percent", maximumFractionDigits: 2 });
	if (mode === "weight_per_goal") {
		return `Your score uses weight per goal. At ${percent}, this goal counts ${weight.toLocaleString("en-US", { maximumFractionDigits: 4 })}× as much as a goal at 100%.`;
	}

	const range = formState.timeGoalRanges.find(item => (item.Minimum ?? 0) > 0);
	if (!range?.Minimum) {
		return "Your score uses weight per minute. With no minimum above zero, this goal adds nothing to it, while time over a maximum still takes away. On a day when no goal has a minimum above zero, weight per goal is used instead.";
	}
	const example = range.TimeType === "all_days" ? "this goal" : goalTypeLabels[range.TimeType];
	return `Your score uses weight per minute. For ${example}, the minimum counts as ${formatHoursMinutes(range.Minimum)} × ${percent}. The time target stays the same.`;
});

type Schema = typeof formState

// What the goal held when the form opened, or null for a new one. The server
// lets a stored name, code or color back through unchanged even when it breaks
// a current rule, so the form has to as well — otherwise a goal written before
// the rules could not be edited here without also being repainted or recoded.
// The weight and the ranges get no such exemption on either side.
const storedIdentity = ref<CatalogIdentity | null>(null)

// The same rules the server enforces, so a rejection is visible before the
// round trip rather than after it. The server is still the authority.
function validate(state: Partial<Schema>): FormError[] {
  const { errors } = catalogIdentityErrors(state, storedIdentity.value)
  const formErrors: FormError[] = (['name', 'code', 'color'] as const)
    .filter((field) => errors[field] != null)
    .map((field) => ({ name: field, message: errors[field]! }))

  const weightError = goalWeightError(state.weight)
  if (weightError) formErrors.push({ name: 'weight', message: weightError })
  const rangesError = validateGoalRanges(state.timeGoalRanges).error
  if (rangesError) formErrors.push({ name: 'goalDurationLimits', message: rangesError })
  if (state.buckets?.length == 0) formErrors.push({ name: 'buckets', message: 'Must select at least one bucket' })
  return formErrors
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	if (submitting.value) return;
	const response = await run(async () => {
		if (!event.data.id) {
			return await $fetch<IActionResult<null>>("/api/goal/create", {
				method: "POST",
				body: {
					name: event.data.name,
					code: event.data.code,
					color: event.data.color,
					weight: event.data.weight,
					favorite: event.data.favorite,
					buckets: event.data.buckets,
					goalRanges: event.data.timeGoalRanges,
				},
			});
		}
		return await $fetch<IActionResult<null>>("/api/goal/edit", {
			method: "POST",
			body: {
				id: event.data.id,
				name: event.data.name,
				code: event.data.code,
				color: event.data.color,
				weight: event.data.weight,
				favorite: event.data.favorite,
				buckets: event.data.buckets,
				goalRanges: event.data.timeGoalRanges,
			},
		});
	}, { pending: submitting, errorTitle: "Couldn't save goal" });

	if (response?.Success) {
		submitting.value = true;
		await returnFromForm("/goals");
	} else if (response != null) {
		// A rejected save is an HTTP 200, so surface the reason here — this is
		// how a form holding a superseded goal id learns to reload.
		notifyError(response.Message || "Please try again.", "Couldn't save goal");
	}
}

watch(goalType, async (newGoalType, oldGoalType) => {
	if (oldGoalType === "default") return;
	switch (newGoalType) {
		case "alldays":
			formState.timeGoalRanges = [
				{
					Id: 0,
					TimeGoalId: 0,
					Minimum: 0,
					Maximum: null,
					TimeType: "all_days",
				},
			];
			break;
		case "weekend":
			formState.timeGoalRanges = [
				{
					Id: 0,
					TimeGoalId: 0,
					Minimum: 0,
					Maximum: null,
					TimeType: "weekdays",
				},
				{
					Id: 0,
					TimeGoalId: 0,
					Minimum: 0,
					Maximum: null,
					TimeType: "weekends",
				},
			];
			break;
		case "separate":
			formState.timeGoalRanges = [];
			for (let i = 0; i < daysOfWeek.length; i++) {
				formState.timeGoalRanges.push({
					Id: 0,
					TimeGoalId: 0,
					Minimum: 0,
					Maximum: null,
					TimeType: daysOfWeek[i]!,
				});
			}
			break;
	}
});

async function deleteGoal() {
	if (submitting.value) return;
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/goal/delete", {
			method: "POST",
			body: {
				id: formState.id,
			},
		}),
		{ pending: submitting, errorTitle: "Couldn't delete goal" }
	);

	if (response?.Success) {
		submitting.value = true;
		await returnFromForm("/goals");
	}
}

onMounted(async () => {
	loadState.value = await run(loadForm, { errorTitle: "Couldn't load goal" }) ?? "error";
});

async function loadForm(): Promise<"ready" | "missing"> {
	activeBuckets.value = await $fetch<Bucket[]>("/api/bucket/all");

	if (!route.params.id) {
		formState.color = randomPresetColor();
		goalType.value = "alldays";

		formState.timeGoalRanges.push({
			Id: 0,
			TimeGoalId: 0,
			Minimum: 0,
			Maximum: null,
			TimeType: "all_days",
		});

		return "ready";
	}

	const currentGoal = await $fetch<EditGoalView | null>(`/api/goal/${route.params.id}`);
	if (currentGoal == null) return "missing";

	formState.id = currentGoal.Id;
	formState.name = currentGoal.Name;
	formState.code = currentGoal.Code;
	storedIdentity.value = { name: currentGoal.Name, code: currentGoal.Code, color: currentGoal.Color };
	// A color stored before the random one was padded can be too short to be a
	// color at all. Nothing rewrote those rows, but the form has to open on
	// something the picker can show and the API will take back — which includes
	// a legacy alpha color, posted back unchanged, so saving a rename doesn't
	// quietly repaint the goal.
	formState.color = normalizeHexColor(currentGoal.Color) ?? (isHexColor(currentGoal.Color) ? currentGoal.Color : randomHexColor());
	formState.weight = currentGoal.Weight;
	formState.favorite = currentGoal.Favorite;
	formState.buckets = currentGoal.Buckets;
	deletedBuckets.value = (await $fetch<Bucket[]>("/api/bucket/alldeleted"))
		.filter((bucket) => currentGoal.Buckets.includes(bucket.Id));

	formState.timeGoalRanges = await $fetch<GoalRange[]>(`/api/goal/ranges/${route.params.id}`);
	if (formState.timeGoalRanges.length > 0) {
		if (formState.timeGoalRanges[0]!.TimeType === "all_days")
			goalType.value = "alldays";
		else if (
			formState.timeGoalRanges[0]!.TimeType === "weekdays" ||
			formState.timeGoalRanges[0]!.TimeType === "weekends"
		)
			goalType.value = "weekend";
		else goalType.value = "separate";
	}

	if (formState.timeGoalRanges.length === 0) {
		goalType.value = "alldays";
		formState.timeGoalRanges.push({
			Id: 0,
			TimeGoalId: 0,
			Minimum: 0,
			Maximum: null,
			TimeType: "all_days",
		});
	}

	if (deletedBuckets.value.length > 0) {
		includeDeletedBuckets.value = true;
	}
	return "ready";
}

function getBucketValue(bucketId: number | undefined) {
	if (bucketId == null) return null;
	return allBuckets.value.find((bucket) => bucket.Id === bucketId);
}

</script>

<style scoped></style>
