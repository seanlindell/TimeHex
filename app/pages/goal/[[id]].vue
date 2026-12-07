<template>
	<div v-if="loadState === 'ready'">
		<div class="m-4">
			<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<h1 class="text-2xl">{{ formState.id ? "Edit Goal" : "Create Goal" }}</h1>

				<div class="md:flex md:flex-wrap md:gap-20">
					<div class="space-y-8">
						<UFormField label="Goal Name" name="name" size="xl">
							<UInput v-model="formState.name" />
						</UFormField>
						<UFormField label="Code" name="code" placeholder="3/4 Character Identifier for Goal" size="xl">
							<UInput v-model="formState.code" />
						</UFormField>
						<div class="flex flex-col gap-2">
							<UFormField label="Color" name="color" size="xl">
								<UColorPicker v-model="formState.color" />
							</UFormField>
							<div>
								<UButton size="xs" variant="soft" color="neutral" @click="setRandomColor()">Random Color</UButton>
							</div>
						</div>
					</div>
					<div class="space-y-8 md:mt-0 mt-4">
						<UFormField label="Weight" name="weight" size="xl">
							<UInputNumber 
							v-model="formState.weight" 
							:step="0.01"
							:format-options="{style: 'percent'}"/>
						</UFormField>
						<UFormField label="Favorite" size="xl">
							<UCheckbox v-model="formState.favorite" />
						</UFormField>
						<UFormField label="Goal Type" name="goalType" size="xl">
							<URadioGroup v-model="goalType" :items="goalTypeOptions" />
						</UFormField>
					</div>
				</div>
				<UFormField label="Goal Duration Limits" name="goalDurationLimits" class="my-8" size="xl">
					<div class="my-4 flex gap-4 flex-wrap">
						<div v-for="range in formState.timeGoalRanges" :key="`${range.TimeType}-${range.Id}`">
							<div class="flex flex-col gap-2">
								<div class="text-xl font-bold text-center">{{ goalTypeLabels[range.TimeType] }}</div>
								<div class="flex gap-1 items-center">
									<div class="font-bold text-center">Min:</div>
									<InputDuration v-if="range.Minimum !== null" v-model="range.Minimum" type="number" />
									<UButton v-if="range.Minimum === null" class="p-3 cursor-pointer" size="xl" icon="i-lucide-plus" aria-label="Set a minimum" @click="() => { range.Minimum = 0 }" />
									<UButton v-if="range.Minimum !== null" class="p-3 cursor-pointer" color="error" icon="i-lucide-x" size="xl" aria-label="Remove the minimum" @click="() => { range.Minimum = null }" />
								</div>
								<div class="flex gap-1 items-center">
									<div class="font-bold text-center">Max:</div>
									<InputDuration v-if="range.Maximum !== null" v-model="range.Maximum" type="number" />
									<UButton v-if="range.Maximum === null" class="p-3 cursor-pointer" size="xl" icon="i-lucide-plus" aria-label="Set a maximum" @click="() => { range.Maximum = 0 }"/>
									<UButton v-if="range.Maximum !== null" class="p-3 cursor-pointer" color="error" icon="i-lucide-x" size="xl" aria-label="Remove the maximum" @click="() => { range.Maximum = null }"/>
								</div>
							</div>
						</div>
					</div>
				</UFormField>
				<div class="flex flex-wrap gap-10">
					<UFormField label="Goal Buckets" name="buckets" size="xl">
						<USelect v-model="formState.buckets" multiple :items="allBuckets" value-key="Id" label-key="Name" class="md:w-150 w-full" />
	
						<div class="flex gap-3 mt-4 flex-wrap">
							<span v-for="bucket in formState.buckets" :key="bucket">
								<div :style="{ color: getBucketValue(bucket)?.Color ?? '#FFFFFF' }" class="text-3xl font-bold border-3 p-2 rounded-2xl hover:bg-elevated cursor-pointer">
									{{ getBucketValue(bucket)?.Code ?? "" }}
								</div>
							</span>
						</div>
	
					</UFormField>
					<UFormField label="Include Deleted Buckets" size="xl">
						<UCheckbox v-model="includeDeletedBuckets" size="xl"/>
					</UFormField>
				</div>

				<div class="flex justify-between">
					<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
					<!-- Only a goal that has loaded can be deleted; the create form has nothing to delete. -->
					<ConfirmationPopup v-if="formState.id" :title="'Delete Goal'" :body="'Are you sure you want to delete this goal?'" @confirm="async () => await deleteGoal()">
						<UButton :disabled="submitting" size="xl" class="cursor-pointer" color="error">Delete</UButton>
					</ConfirmationPopup>
				</div>
			</UForm>
		</div>
	</div>
	<div v-else-if="loadState === 'missing' || loadState === 'error'" class="m-4 space-y-4">
		<h1 class="text-2xl">{{ loadState === 'missing' ? 'Goal not found' : "Couldn't load goal" }}</h1>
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
const deletedBuckets = ref<Bucket[]>([]);

const goalType = ref("default");
const goalTypeOptions = ref([
	{ value: "alldays", label: "Goal for all days" },
	{ value: "weekend", label: "Seperate weekend/weekday goals" },
	{ value: "seperate", label: "Seperate daily goals" },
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

function setRandomColor() {
	formState.color = randomHexColor();
}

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
	deletedBuckets.value = await $fetch<Bucket[]>("/api/bucket/alldeleted");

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

	let includesDeletedBucket = false;
	formState.buckets.forEach(bucket => {
		if (deletedBuckets.value.find((deletedBucket) => deletedBucket.Id === bucket)) {
			includesDeletedBucket = true;
		}
	});

	if (includesDeletedBucket) {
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
