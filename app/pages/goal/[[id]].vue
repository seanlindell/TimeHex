<template>
	<div v-if="!loading">
		<UForm :validate="validate" :state="formState" @submit="onSubmit">
			<CockpitFormShell :title="formState.id ? 'Edit goal' : 'New goal'" description="A target for the time in one or more buckets, read as a gauge on every page.">
				<UFormField label="Name" name="name">
					<UInput v-model="formState.name" class="w-full" placeholder="Goal name" />
				</UFormField>
				<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<UFormField label="Code" name="code" help="Up to four characters.">
						<UInput v-model="formState.code" class="w-full readout" placeholder="CODE" />
					</UFormField>
					<UFormField label="Weight" name="weight" help="Its share of the day percentage.">
						<UInputNumber
							v-model="formState.weight"
							:step="0.01"
							:format-options="{ style: 'percent' }"
							class="w-full readout"
						/>
					</UFormField>
				</div>
				<UFormField label="Colour" name="color">
					<div class="flex flex-wrap items-start gap-4">
						<UColorPicker v-model="formState.color" size="sm" />
						<div class="flex flex-col gap-2">
							<div class="panel-raised px-3 py-2 flex items-center gap-3">
								<span class="size-1.5 rounded-full" :style="{ backgroundColor: formState.color ?? 'transparent' }" aria-hidden="true" />
								<span class="readout text-lg font-semibold" :style="{ color: formState.color ?? undefined }">{{ formState.code || "CODE" }}</span>
								<span class="readout text-xs text-muted">{{ formState.color ?? "—" }}</span>
							</div>
							<div>
								<UButton size="xs" variant="outline" color="neutral" icon="i-lucide-dices" @click="setRandomColor()">Random colour</UButton>
							</div>
						</div>
					</div>
				</UFormField>
				<UCheckbox v-model="formState.favorite" label="Favourite" description="Listed first on the goal readouts." />

				<div class="border-t border-default pt-4 flex flex-col gap-4">
					<UFormField label="Schedule" name="goalType">
						<URadioGroup v-model="goalType" :items="goalTypeOptions" />
					</UFormField>
					<UFormField label="Duration limits" name="goalDurationLimits" help="A minimum, a maximum, or both, for each day the goal applies to.">
						<div class="flex flex-col divide-y divide-muted panel-raised">
							<div v-for="range in formState.timeGoalRanges" :key="range.TimeType" class="grid grid-cols-1 gap-3 p-3 sm:grid-cols-[7rem_1fr_1fr] sm:items-center">
								<div class="text-sm font-medium text-highlighted">{{ goalTypeLabels[range.TimeType] }}</div>
								<div class="flex items-center gap-2">
									<span class="readout text-xs text-muted w-7">min</span>
									<InputDuration v-if="range.Minimum !== null" v-model="range.Minimum" type="number" />
									<UButton v-if="range.Minimum === null" size="xs" variant="outline" color="neutral" icon="i-lucide-plus" aria-label="Set a minimum" @click="(range.Minimum = 0)">Set</UButton>
									<UButton v-if="range.Minimum !== null" size="xs" variant="ghost" color="neutral" icon="i-lucide-x" aria-label="Remove the minimum" @click="(range.Minimum = null)" />
								</div>
								<div class="flex items-center gap-2">
									<span class="readout text-xs text-muted w-7">max</span>
									<InputDuration v-if="range.Maximum !== null" v-model="range.Maximum" type="number" />
									<UButton v-if="range.Maximum === null" size="xs" variant="outline" color="neutral" icon="i-lucide-plus" aria-label="Set a maximum" @click="(range.Maximum = 0)">Set</UButton>
									<UButton v-if="range.Maximum !== null" size="xs" variant="ghost" color="neutral" icon="i-lucide-x" aria-label="Remove the maximum" @click="(range.Maximum = null)" />
								</div>
							</div>
						</div>
					</UFormField>
				</div>

				<div class="border-t border-default pt-4 flex flex-col gap-4">
					<UFormField label="Buckets" name="buckets" help="Time in any of these buckets counts toward the goal.">
						<USelect v-model="formState.buckets" multiple :items="allBuckets" value-key="Id" label-key="Name" placeholder="Choose buckets" class="w-full" />
						<div v-if="formState.buckets.length > 0" class="flex gap-1.5 mt-2 flex-wrap">
							<span
								v-for="bucket in formState.buckets"
								:key="bucket"
								class="readout inline-flex items-center gap-1.5 text-xs leading-none px-1.5 py-1 rounded-sm border"
								:style="{ color: getBucketValue(bucket)?.Color ?? undefined, borderColor: (getBucketValue(bucket)?.Color ?? '#888888') + '66' }"
							><span class="size-1.5 rounded-full" :style="{ backgroundColor: getBucketValue(bucket)?.Color ?? undefined }" aria-hidden="true" />{{ getBucketValue(bucket)?.Code ?? "" }}</span>
						</div>
					</UFormField>
					<UCheckbox v-model="includeDeletedBuckets" label="Include deleted buckets" />
				</div>

				<template #actions>
					<UButton :loading="submitting" type="submit">Save</UButton>
					<UButton color="neutral" variant="ghost" @click="router.back()">Cancel</UButton>
				</template>
				<template v-if="formState.id" #danger>
					<ConfirmationPopup :title="'Delete Goal'" :body="'Are you sure you want to delete this goal?'" @confirm="async () => await deleteGoal()">
						<UButton color="error" variant="outline" icon="i-lucide-trash-2">Delete</UButton>
					</ConfirmationPopup>
				</template>
			</CockpitFormShell>
		</UForm>
	</div>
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

const loading = ref(true);
const submitting = ref(false);

const { run, notifyError } = useApi();

const route = useRoute();
const router = useRouter();

const includeDeletedBuckets = ref(false);
watch(includeDeletedBuckets, (newValue: boolean) => {
	if (newValue == true || loading.value) return;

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
	{ value: "alldays", label: "The same every day" },
	{ value: "weekend", label: "Weekdays and weekends apart" },
	{ value: "seperate", label: "Each day of the week on its own" },
]);

const goalTypeLabels = {
	all_days: "Every day",
	weekdays: "Weekdays",
	weekends: "Weekends",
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
		router.back();
	} else if (response != null) {
		// A rejected save is an HTTP 200, so surface the reason here — this is
		// how a form holding a superseded goal id learns to reload.
		notifyError(new Error(response.Message || "Please try again."), "Couldn't save goal");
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
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/goal/delete", {
			method: "POST",
			body: {
				id: formState.id,
			},
		}),
		{ errorTitle: "Couldn't delete goal" }
	);

	if (response?.Success) {
		router.back();
	}
}

onMounted(() => run(async () => {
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

		return;
	}

	const currentGoal = await $fetch<EditGoalView>(`/api/goal/${route.params.id}`);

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
}, { pending: loading, errorTitle: "Couldn't load goal" }));

function getBucketValue(bucketId: number | undefined) {
	if (bucketId == null) return null;
	return allBuckets.value.find((bucket) => bucket.Id === bucketId);
}

</script>

<style scoped></style>
