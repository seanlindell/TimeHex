<template>
	<div v-if="!loading">
		<div class="m-4">
			<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<div class="text-2xl"> {{ formState.id ? "Edit Goal" : "Create Goal" }}</div>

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
						<UFormField label="Favorite" name="favorite" size="xl">
							<UCheckbox v-model="formState.favorite" />
						</UFormField>
						<UFormField label="Goal Type" name="goalType" size="xl">
							<URadioGroup v-model="goalType" :items="goalTypeOptions" />
						</UFormField>
					</div>
				</div>
				<UFormField label="Goal Duration Limits" name="goalDurationLimits" class="my-8" size="xl">
					<div class="my-4 flex gap-4 flex-wrap">
						<div v-for="range in formState.timeGoalRanges" :key="range.id">
							<div class="flex flex-col gap-2">
								<div class="text-xl font-bold text-center">{{ goalTypeLabels[range.time_type] }}</div>
								<div class="flex gap-1 items-center">
									<div class="font-bold text-center">Min:</div>
									<InputDuration v-if="range.minimum !== null" v-model="range.minimum" type="number" />
									<UButton v-if="range.minimum === null" class="p-3 cursor-pointer" size="xl" icon="i-heroicons:plus" @click="(range.minimum = 0)" />
									<UButton v-if="range.minimum !== null" class="p-3 cursor-pointer" color="error" icon="i-heroicons:x-mark" size="xl" @click="(range.minimum = null)" />
								</div>
								<div class="flex gap-1 items-center">
									<div class="font-bold text-center">Max:</div>
									<InputDuration v-if="range.maximum !== null" v-model="range.maximum" type="number" />
									<UButton v-if="range.maximum === null" class="p-3 cursor-pointer" size="xl" icon="i-heroicons:plus" @click="(range.maximum = 0)"/>
									<UButton v-if="range.maximum !== null" class="p-3 cursor-pointer" color="error" icon="i-heroicons:x-mark" size="xl" @click="(range.maximum = null)"/>
								</div>
							</div>
						</div>
					</div>
				</UFormField>
				<div class="flex flex-wrap gap-10">
					<UFormField label="Goal Buckets" name="buckets" size="xl">
						<USelect v-model="formState.buckets" multiple :items="allBuckets" value-key="id" label-key="name" class="md:w-150 w-full" />
	
						<div class="flex gap-3 mt-4 flex-wrap">
							<span v-for="bucket in formState.buckets" :key="bucket">
								<div :style="{ color: getBucketValue(bucket)?.color ?? '#FFFFFF' }" class="text-3xl font-bold border-3 p-2 rounded-2xl hover:bg-elevated cursor-pointer">
									{{ getBucketValue(bucket)?.code ?? "" }}
								</div>
							</span>
						</div>
	
					</UFormField>
					<UFormField label="Include Deleted Buckets" name="includeDeletedBuckets" size="xl">
						<UCheckbox v-model="includeDeletedBuckets" size="xl"/>
					</UFormField>
				</div>

				<div class="flex justify-between">
					<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
					<ConfirmationPopup :title="'Delete Goal'" :body="'Are you sure you want to delete this goal?'" @confirm="async () => await deleteGoal()">
						<UButton size="xl" class="cursor-pointer" color="error">Delete</UButton>
					</ConfirmationPopup>
				</div>
			</UForm>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { dataTimeBucketType } from "~~/shared/types/dataTimeBucket.interface";
import type { dataTimeGoalRangeType } from "~~/shared/types/dataTimeGoalRange.interface";
import type { dataTimeGoalType } from "~~/shared/types/dataTimeGoal.interface";
import type { FormError, FormSubmitEvent } from "@nuxt/ui";

const loading = ref(true);
const submitting = ref(false);

const route = useRoute();
const router = useRouter();

const includeDeletedBuckets = ref(false);
watch(includeDeletedBuckets, (newValue: boolean) => {
	if (newValue == true || loading.value) return;

	formState.buckets = formState.buckets.filter((bucket) => activeBuckets.value.find((activeBucket) => activeBucket.id === bucket));
});

const allBuckets = computed(() => {
	if (includeDeletedBuckets.value) {
		return activeBuckets.value.concat(deletedBuckets.value);
	}
	else {
		return activeBuckets.value;
	}
});

const activeBuckets = ref<dataTimeBucketType[]>([]);
const deletedBuckets = ref<dataTimeBucketType[]>([]);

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
	timeGoalRanges: dataTimeGoalRangeType[];
}>({
	id: undefined,
	name: "",
	code: "",
	color: "#FFFFFF",
	weight: 1,
	favorite: false,
	buckets: new Array<number>(),
	timeGoalRanges: new Array<dataTimeGoalRangeType>()
})

type Schema = typeof formState

function validate(state: Partial<Schema>): FormError[] {
  const errors = []
  if (!state.name) errors.push({ name: 'name', message: 'Required' })
  if (!state.code) errors.push({ name: 'code', message: 'Required' })
  if (state.code?.length != 3 && state.code?.length != 4) errors.push({ name: 'code', message: 'Must be 3 or 4 capital letters' })
  if (state.code?.toUpperCase() !== state.code) errors.push({ name: 'code', message: 'Must be 3 or 4 capital letters' })
  if (!state.color) errors.push({ name: 'color', message: 'Required' })
  if ((state.weight ?? 0) <= 0) errors.push({ name: 'weight', message: 'Must be greater than 0' })
  if (state.buckets?.length == 0) errors.push({ name: 'buckets', message: 'Must select at least one bucket' })
  return errors
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	submitting.value = true;

	let response;
	if (!event.data.id) {
		response = await $fetch("/api/goal/create", {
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
	if (event.data.id) {
		response = await $fetch("/api/goal/edit", {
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
	}

	if (response?.statusCode === 200) {
		router.back();
	}
	submitting.value = false;
}

watch(goalType, async (newGoalType, oldGoalType) => {
	if (oldGoalType === "default") return;
	switch (newGoalType) {
		case "alldays":
			formState.timeGoalRanges = [
				{
					id: 0,
					time_goal_id: 0,
					minimum: 0,
					maximum: null,
					time_type: "all_days",
				},
			];
			break;
		case "weekend":
			formState.timeGoalRanges = [
				{
					id: 0,
					time_goal_id: 0,
					minimum: 0,
					maximum: null,
					time_type: "weekdays",
				},
				{
					id: 0,
					time_goal_id: 0,
					minimum: 0,
					maximum: null,
					time_type: "weekends",
				},
			];
			break;
		case "seperate":
			formState.timeGoalRanges = [];
			for (let i = 0; i < daysOfWeek.length; i++) {
				formState.timeGoalRanges.push({
					id: 0,
					time_goal_id: 0,
					minimum: 0,
					maximum: null,
					time_type: daysOfWeek[i]!,
				});
			}
			break;
	}
});

function setRandomColor() {
	formState.color = "#" + Math.floor(Math.random() * 16777215).toString(16);
}

async function deleteGoal() {
	const response = await $fetch("/api/goal/delete", {
		method: "POST",
		body: {
			id: formState.id,
		},
	});

	if (response.statusCode === 200) {
		router.back();
	}
}

onMounted(async () => {
	activeBuckets.value = await $fetch("/api/bucket/all");
	deletedBuckets.value = await $fetch("/api/bucket/alldeleted");

	if (!route.params.id) {

		loading.value = false;
		goalType.value = "alldays";

		formState.timeGoalRanges.push({
			id: 0,
			time_goal_id: 0,
			minimum: 0,
			maximum: null,
			time_type: "all_days",
		});

		return;
	}

	const currentGoal = await $fetch<dataTimeGoalType>(`/api/goal/${route.params.id}`);

	formState.id = currentGoal.id;
	formState.name = currentGoal.name;
	formState.code = currentGoal.code;
	formState.color = currentGoal.color;
	formState.weight = currentGoal.weight;
	formState.favorite = currentGoal.favorite;
	formState.buckets = currentGoal.buckets;

	formState.timeGoalRanges = await $fetch<dataTimeGoalRangeType[]>(`/api/goal/ranges/${route.params.id}`);
	if (formState.timeGoalRanges.length > 0) {
		if (formState.timeGoalRanges[0]!.time_type === "all_days")
			goalType.value = "alldays";
		else if (
			formState.timeGoalRanges[0]!.time_type === "weekdays" ||
			formState.timeGoalRanges[0]!.time_type === "weekends"
		)
			goalType.value = "weekend";
		else goalType.value = "seperate";
	}

	if (formState.timeGoalRanges.length === 0) {
		formState.timeGoalRanges.push({
			id: 0,
			time_goal_id: 0,
			minimum: 0,
			maximum: null,
			time_type: "all_days",
		});
	}

	let includesDeletedBucket = false;
	formState.buckets.forEach(bucket => {
		if (deletedBuckets.value.find((deletedBucket) => deletedBucket.id === bucket)) {
			includesDeletedBucket = true;
		}
	});

	if (includesDeletedBucket) {
		includeDeletedBuckets.value = true;
	}

	loading.value = false;
});

function getBucketValue(bucketId: number | undefined) {
	if (bucketId == null) return null;
	return allBuckets.value.find((bucket) => bucket.id === bucketId);
}

</script>

<style scoped></style>
