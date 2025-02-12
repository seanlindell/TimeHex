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
				<input
					type="text"
					v-model="goal.name"
					placeholder="Goal Name"
				/>
			</div>
			<div>
				Code:
				<input
					type="text"
					v-model="goal.code"
					placeholder="Goal Code"
				/>
			</div>
			<div>
				Color:
				<input
					type="color"
					v-model="goal.color"
					placeholder="Goal Color"
				/>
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
				Goal Duration Limits:
			</div>
			<div>
				<h2>Goal Buckets</h2>
				<div v-for="bucket in goal.buckets" :key="bucket"> 
					<div :style="{ color: getBucketValue(bucket)?.color ?? '#FFFFFF' }" @click="removeBucket(bucket)">
						{{ getBucketValue(bucket)?.code ?? "" }}
					</div>
				</div>
			</div>
			<div>
				<h2>Add Buckets</h2>
				<div v-for="bucket in excludedBucketIds" :key="bucket"> 
					<div :style="{ color: getBucketValue(bucket)?.color ?? '#FFFFFF' }" @click="addBucket(bucket)">
						{{ getBucketValue(bucket)?.code ?? "" }}
					</div>
				</div>
			</div>
			<UButton @click="cancel">Cancel</UButton>
			<UButton @click="save">Save</UButton>
		</div>
	</div>
</template>

<script setup lang="ts">
import { timeBuckets, timeGoalRanges } from '~/db/schema';

const loading = ref(true);
const route = useRoute();
const goal = ref({
	name: "",
	code: "",
	color: "#FFFFFF",
	id: null,
	user_id: null,
    favorite: false,
	buckets: new Array<number>()
});
const excludedBucketIds = ref(new Array<number>());
const allBuckets = ref(new Array<typeof timeBuckets.$inferSelect>());
const goalRanges = ref(new Array<typeof timeGoalRanges.$inferSelect>());
const goalType = ref("all_days");
const goalTypeOptions = ref([
	{ value: "alldays", label: "Goal for all days" },
	{ value: "weekend", label: "Seperate weekend/weekday goals" },
	{ value: "seperate", label: "Seperate daily goals" },
]);

onMounted(async () => {
	allBuckets.value = await $fetch("/api/bucket/all");
	
	if (!route.params.id) {
		excludedBucketIds.value = allBuckets.value.map(bucket => bucket.id);

		loading.value = false;
		return;
	}

	goal.value = await $fetch(`/api/goal/${route.params.id}`);

	allBuckets.value.forEach(bucket => {
		if (!goal.value.buckets.includes(bucket.id)) {
			excludedBucketIds.value.push(bucket.id);
		}
	});

	loading.value = false;
});

function getBucketValue(bucketId: number) {
	return allBuckets.value.find(bucket => bucket.id === bucketId);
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
				user_id: goal.value.user_id,
				favorite: goal.value.favorite,
				buckets: goal.value.buckets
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
				user_id: goal.value.user_id,
				favorite: goal.value.favorite,
				buckets: goal.value.buckets
			},
		});
	}

	if (response?.statusCode === 200) {
		navigateTo("/dashboard");
	}
}

function cancel() {
	navigateTo("/dashboard");
}
</script>

<style scoped>

</style>