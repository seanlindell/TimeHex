<template>
	<div v-if="loadState === 'ready'">
		<div>
			<UForm :validate="validate" :state="formState" class="max-w-4xl" @submit="onSubmit">
				<h1 class="display text-3xl md:text-4xl text-highlighted">{{ formState.id ? "Edit Goal" : "Create Goal" }}</h1>

				<div class="panel p-5 sm:p-7 mt-6">
					<div class="grid gap-8 md:grid-cols-[minmax(0,1fr)_15rem]">
						<div class="space-y-6 min-w-0">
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
						<div class="space-y-6 order-first md:order-none">
							<CatalogPreview :code="formState.code" :name="formState.name" :color="formState.color" class="max-w-60 md:max-w-none" />
							<UCheckbox v-model="formState.favorite" size="xl" label="Favorite" />
						</div>
					</div>

					<div class="mt-8 pt-8 border-t border-default grid gap-8 md:grid-cols-2">
						<UFormField label="Goal Type" name="goalType" size="xl">
							<URadioGroup v-model="goalType" :items="goalTypeOptions" />
						</UFormField>
						<UFormField label="Weight" name="weight" size="xl" help="How much this goal counts toward the day's score, next to your other goals.">
							<UInputNumber v-model="formState.weight" :step="0.01" :format-options="{ style: 'percent' }" />
						</UFormField>
					</div>

					<UFormField label="Goal Duration Limits" name="goalDurationLimits" class="mt-8" size="xl">
						<div class="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
							<div v-for="range in formState.timeGoalRanges" :key="`${range.TimeType}-${range.Id}`" class="rounded-xl border border-default p-4">
								<div class="font-bold text-highlighted mb-3">{{ goalTypeLabels[range.TimeType] }}</div>
								<div class="grid grid-cols-[2.5rem_auto] items-center justify-start gap-x-2 gap-y-3">
									<span class="font-semibold">Min:</span>
									<div class="flex items-center gap-1.5">
										<template v-if="range.Minimum !== null">
											<InputDuration v-model="range.Minimum" type="number" />
											<UButton class="cursor-pointer" color="neutral" variant="ghost" icon="i-lucide-x" size="xl" aria-label="Remove the minimum" @click="() => { range.Minimum = null }" />
										</template>
										<UButton v-else class="cursor-pointer" color="neutral" variant="outline" size="xl" icon="i-lucide-plus" aria-label="Set a minimum" @click="() => { range.Minimum = 0 }">None</UButton>
									</div>
									<span class="font-semibold">Max:</span>
									<div class="flex items-center gap-1.5">
										<template v-if="range.Maximum !== null">
											<InputDuration v-model="range.Maximum" type="number" />
											<UButton class="cursor-pointer" color="neutral" variant="ghost" icon="i-lucide-x" size="xl" aria-label="Remove the maximum" @click="() => { range.Maximum = null }" />
										</template>
										<UButton v-else class="cursor-pointer" color="neutral" variant="outline" size="xl" icon="i-lucide-plus" aria-label="Set a maximum" @click="() => { range.Maximum = 0 }">None</UButton>
									</div>
								</div>
							</div>
						</div>
					</UFormField>

					<div class="mt-8 space-y-3">
						<UFormField label="Goal Buckets" name="buckets" size="xl">
							<USelect v-model="formState.buckets" multiple :items="allBuckets" value-key="Id" label-key="Name" class="w-full" />
						</UFormField>
						<div v-if="formState.buckets.length" class="flex gap-2 flex-wrap">
							<BucketCode v-for="bucket in formState.buckets" :key="bucket" :code="getBucketValue(bucket)?.Code ?? ''" :color="getBucketValue(bucket)?.Color ?? 'currentColor'" />
						</div>
						<UCheckbox v-if="deletedBuckets.length > 0" v-model="includeDeletedBuckets" size="xl" label="Include Deleted Buckets" />
					</div>

					<div class="flex items-center justify-between gap-3 mt-8 pt-5 border-t border-default">
						<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
						<!-- Only a goal that has loaded can be deleted; the create form has nothing to delete. -->
						<ConfirmationPopup v-if="formState.id" :title="'Delete Goal'" :body="'Are you sure you want to delete this goal?'" @confirm="async () => await deleteGoal()">
							<UButton :disabled="submitting" size="xl" class="cursor-pointer" color="error" variant="outline" icon="i-lucide-trash-2">Delete</UButton>
						</ConfirmationPopup>
					</div>
				</div>
			</UForm>
		</div>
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
	{ value: "seperate", label: "Separate daily goals" },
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
		case "seperate":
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
		else goalType.value = "seperate";
	}

	if (formState.timeGoalRanges.length === 0) {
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
