<template>
	<div v-show="!loading">
		<div v-if="bucket.id">
			<h1>Edit Bucket - {{ bucket.name }}</h1>
		</div>
		<div v-else>
			<h1>Create Bucket</h1>
		</div>

		<div>
			<div>
				Name:
				<input v-model="bucket.name" type="text" placeholder="Bucket Name" >
			</div>
			<div>
				Code:
				<input v-model="bucket.code" type="text" placeholder="Bucket Code" >
			</div>
			<div>
				Color:
				<input v-model="bucket.color" type="color" placeholder="Bucket Color" >
			</div>

			<div class="flex items-space-between gap-x-2">
				<UButton class="cursor-pointer" @click="cancel">Cancel</UButton>
				<UButton class="cursor-pointer" @click="save">Save</UButton>
			</div>
		</div>
	</div>
</template>

<script lang="ts" setup>
import type { timeBucketType } from '#shared/types/timeBucket.interface';

const loading = ref(true);
const route = useRoute();
const bucket = ref<timeBucketType>({
	name: "",
	code: "",
	color: "#FFFFFF",
	id: 0,
	user_id: 0
});

onMounted(async () => {
	if (!route.params.id) {
		loading.value = false;
		return;
	}
	bucket.value = await $fetch<timeBucketType>(`/api/bucket/${route.params.id}`);
	loading.value = false;
});

async function save() {
	let response;
	if (!bucket.value.id) {
		response = await $fetch("/api/bucket/create", {
			method: "POST",
			body: {
				name: bucket.value.name,
				code: bucket.value.code,
				color: bucket.value.color,
				user_id: bucket.value.user_id,
			},
		});
	}
	if (bucket.value.id) {
		response = await $fetch("/api/bucket/edit", {
			method: "POST",
			body: {
				id: bucket.value.id,
				name: bucket.value.name,
				code: bucket.value.code,
				color: bucket.value.color,
				user_id: bucket.value.user_id,
			},
		});
	}

	if (response?.statusCode === 200) {
		navigateTo("/buckets");
	}
}

function cancel() {
	navigateTo("/buckets");
}
</script>

<style></style>
