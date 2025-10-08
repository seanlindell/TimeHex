<template>
	<div v-show="!loading">
		<div v-if="goal.id">
			<h1>Edit Goal - {{ goal.name }}</h1>
		</div>
		<div v-else>
			<h1>Create Goal</h1>
		</div>

		<div>
			<div>
				Name:
				<input type="text" v-model="goal.name" placeholder="Goal Name" />
			</div>
			<div>
				Code:
				<input type="text" v-model="goal.code" placeholder="Goal Code" />
			</div>
			<div>
				Color:
				<input type="color" v-model="goal.color" placeholder="Goal Color" />
			</div>
			<div>
				Weight:
				<UInputNumber 
					v-model="goal.weight" 
					:step="0.01"
					:format-options="{
						style: 'percent'
					}"/>
			</div>
			<div>
				Favorite:
				<UCheckbox v-model="goal.favorite" />
			</div>
			<div>
				Goal Type:
				<URadioGroup v-model="goalType" :items="goalTypeOptions" />
			</div>
			<div>
				Goal Duration Limits (in minutes):
				<div v-for="range in goalRanges" :key="range.id">
					<div>
						<h2>{{ goalTypeLabels[range.time_type] }}</h2>
						<div>
							Minimum:
							<UInput
								v-if="range.minimum !== null"
								type="number"
								v-model="range.minimum"
							/>
							<UButton
								v-if="range.minimum === null"
								@click="(range.minimum = 0)"
								>Set</UButton
							>
							<UButton
								v-if="range.minimum !== null"
								@click="(range.minimum = null)"
								color="error"
								>Remove</UButton
							>
						</div>
						<div>
							Maximum:
							<UInput
								v-if="range.maximum !== null"
								type="number"
								v-model="range.maximum"
							/>
							<UButton
								v-if="range.maximum === null"
								@click="(range.maximum = 0)"
								>Set</UButton
							>
							<UButton
								v-if="range.maximum !== null"
								@click="(range.maximum = null)"
								color="error"
								>Remove</UButton
							>
						</div>
					</div>
				</div>
			</div>
			<div>Goal Duration Limits:</div>
			<div>
				<h2>Goal Buckets</h2>
				<div v-for="bucket in goal.buckets" :key="bucket">
					<div
						:style="{ color: getBucketValue(bucket)?.color ?? '#FFFFFF' }"
						@click="removeBucket(bucket)"
					>
						{{ getBucketValue(bucket)?.code ?? "" }}
					</div>
				</div>
			</div>
			<div>
				<h2>Add Buckets</h2>
				<div v-for="bucket in excludedBucketIds" :key="bucket">
					<div
						:style="{ color: getBucketValue(bucket)?.color ?? '#FFFFFF' }"
						@click="addBucket(bucket)"
					>
						{{ getBucketValue(bucket)?.code ?? "" }}
					</div>
				</div>
			</div>
			<div class="flex justify-between gap-x-2">
				<div class="flex gap-x-2">
					<UButton class="cursor-pointer" @click="cancel">Cancel</UButton>
					<UButton class="cursor-pointer" @click="save">Save</UButton>
				</div>
				<div v-if="goal.id">
					<UButton color="error" icon="i-heroicons:trash" class="cursor-pointer" @click="deleteGoal">Delete</UButton>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import { timeBuckets, timeGoalRanges, goalTimeTypeEnum } from "~/db/schema";

const loading = ref(true);
const route = useRoute();
const goal = ref({
	name: "",
	code: "",
	color: "#FFFFFF",
	weight: 1,
	id: null,
	user_id: null,
	favorite: false,
	buckets: new Array<number>(),
});
const excludedBucketIds = ref(new Array<number>());
const allBuckets = ref(new Array<typeof timeBuckets.$inferSelect>());
const goalRanges = ref(new Array<typeof timeGoalRanges.$inferSelect>());
goalRanges.value.push({
	id: 0,
	time_goal_id: 0,
	minimum: 0,
	maximum: 0,
	time_type: "all_days",
});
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

watch(goalType, async (newGoalType, oldGoalType) => {
	if (oldGoalType === "default") return;
	switch (newGoalType) {
		case "alldays":
			goalRanges.value = [
				{
					id: 0,
					time_goal_id: 0,
					minimum: 0,
					maximum: 0,
					time_type: "all_days",
				},
			];
			break;
		case "weekend":
			goalRanges.value = [
				{
					id: 0,
					time_goal_id: 0,
					minimum: 0,
					maximum: 0,
					time_type: "weekdays",
				},
				{
					id: 0,
					time_goal_id: 0,
					minimum: 0,
					maximum: 0,
					time_type: "weekends",
				},
			];
			break;
		case "seperate":
			goalRanges.value = [];
			for (let i = 0; i < daysOfWeek.length; i++) {
				goalRanges.value.push({
					id: 0,
					time_goal_id: 0,
					minimum: 0,
					maximum: 0,
					time_type: daysOfWeek[i],
				});
			}
			break;
	}
});

onMounted(async () => {
	allBuckets.value = await $fetch("/api/bucket/all");

	if (!route.params.id) {
		excludedBucketIds.value = allBuckets.value.map((bucket) => bucket.id);

		loading.value = false;
		goalType.value = "alldays";
		return;
	}

	goal.value = await $fetch(`/api/goal/${route.params.id}`);
	allBuckets.value.forEach((bucket) => {
		if (!goal.value.buckets.includes(bucket.id)) {
			excludedBucketIds.value.push(bucket.id);
		}
	});

	goalRanges.value = await $fetch(`/api/goal/ranges/${route.params.id}`);
	if (goalRanges.value.length > 0) {
		if (goalRanges.value[0].time_type === "all_days")
			goalType.value = "alldays";
		else if (
			goalRanges.value[0].time_type === "weekdays" ||
			goalRanges.value[0].time_type === "weekends"
		)
			goalType.value = "weekend";
		else goalType.value = "seperate";
	}

	if (goalRanges.value.length === 0) {
		goalRanges.value.push({
			id: 0,
			time_goal_id: 0,
			minimum: 0,
			maximum: 0,
			time_type: "all_days",
		});
	}

	loading.value = false;
});

function getBucketValue(bucketId: number) {
	return allBuckets.value.find((bucket) => bucket.id === bucketId);
}

function removeBucket(bucketId: number) {
	goal.value.buckets.splice(goal.value.buckets.indexOf(bucketId), 1);
	excludedBucketIds.value.push(bucketId);
}

function addBucket(bucketId: number) {
	goal.value.buckets.push(bucketId);
	excludedBucketIds.value.splice(excludedBucketIds.value.indexOf(bucketId), 1);
}

async function save() {
	let response;
	if (!goal.value.id) {
		response = await $fetch("/api/goal/create", {
			method: "POST",
			body: {
				name: goal.value.name,
				code: goal.value.code,
				color: goal.value.color,
				weight: goal.value.weight,
				user_id: goal.value.user_id,
				favorite: goal.value.favorite,
				buckets: goal.value.buckets,
				goalRanges: goalRanges.value,
			},
		});
	}
	if (goal.value.id) {
		response = await $fetch("/api/goal/edit", {
			method: "POST",
			body: {
				id: goal.value.id,
				name: goal.value.name,
				code: goal.value.code,
				color: goal.value.color,
				weight: goal.value.weight,
				user_id: goal.value.user_id,
				favorite: goal.value.favorite,
				buckets: goal.value.buckets,
				goalRanges: goalRanges.value,
			},
		});
	}

	if (response?.statusCode === 200) {
		navigateTo("/dashboard");
	}
}

async function deleteGoal() {
	const response = await $fetch(`/api/goal/delete`, {
		method: "POST",
		body: {
			id: goal.value.id,
		},
	});

	if (response?.statusCode === 200) {
		navigateTo("/dashboard");
	}
}

function cancel() {
	navigateTo("/dashboard");
}
</script>

<style scoped></style>
