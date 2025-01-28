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
				<h2>Goal Buckets</h2>
			</div>

			<button @click="cancel">Cancel</button>
			<button @click="save">Save</button>
		</div>
	</div>
</template>

<script setup lang="ts">
const loading = ref(true);
const route = useRoute();
const goal = ref({
	name: "",
	code: "",
	color: "#FFFFFF",
	id: null,
	user_id: null,
    favorite: false,
	buckets: [],
});
const userBuckets = ref([]);

onMounted(async () => {
	if (!route.params.id) {
		loading.value = false;
		return;
	}
	goal.value = await $fetch(`/api/goal/${route.params.id}`);
	userBuckets.value = await $fetch("/api/bucket/all");
	userBuckets.value = userBuckets.value.filter((bucket) => !goal.value.buckets.includes(bucket));
	loading.value = false;
});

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