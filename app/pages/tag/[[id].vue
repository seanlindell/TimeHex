<template>
	<div v-if="!loading">
        <div class="m-4">
			<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<div class="text-2xl"> {{ formState.id ? "Edit Tag" : "Create Tag" }}</div>

				<UFormField label="Name" name="name" placeholder="Tag Name" size="xl">
					<UInput v-model="formState.name" />
				</UFormField>
				<UFormField label="Code" name="code" placeholder="Tag Code" size="xl">
					<UInput v-model="formState.code" />
				</UFormField>
				<UFormField label="Color" name="color" size="xl">
					<UColorPicker v-model="formState.color" />
				</UFormField>
				<div class="pb-8">
					<UButton size="xs" variant="soft" color="neutral" @click="setRandomColor()">Random Color</UButton>
				</div>

				<div class="flex justify-between">
					<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
					<ConfirmationPopup :title="'Delete Bucket'" :body="'Are you sure you want to delete this tag? It will be removed from any entries it has been attached to and permanently deleted.'" @confirm="async () => await deleteTag()">
						<UButton v-if="isExistingTag" size="xl" class="cursor-pointer" color="error">Delete</UButton>
					</ConfirmationPopup>
				</div>
			</UForm>
		</div>
    </div>
</template>

<script lang="ts" setup>
import type { Tag } from '~~/shared/types/service/Tag';
import type { IActionResult } from '~~/shared/types/view/interfaces/IActionResult';
import type { FormError, FormSubmitEvent } from '@nuxt/ui'
import { UColorPicker, UFormField } from '#components'
import { isHexColor, randomHexColor } from '~~/shared/utils/color'

const loading = ref(false);
const submitting = ref(false);

const { run } = useApi();

const route = useRoute();
const router = useRouter();

const isExistingTag = computed(() => route.params.id != undefined && route.params.id != null && route.params.id !== "");

const formState = reactive<{
	id: number | undefined;
	name: string | undefined;
	code: string | undefined;
	color: string | undefined;
}>({
	id: undefined,
	name: undefined,
	code: undefined,
	color: undefined
})

type Schema = typeof formState

function validate(state: Partial<Schema>): FormError[] {
  const errors = []
  if (!state.name) errors.push({ name: 'name', message: 'Required' })
  if (!state.code) errors.push({ name: 'code', message: 'Required' })
  if (state.code?.length != 3 && state.code?.length != 4) errors.push({ name: 'code', message: 'Must be 3 or 4 capital letters' })
  if (state.code?.toUpperCase() !== state.code) errors.push({ name: 'code', message: 'Must be 3 or 4 capital letters' })
  if (!state.color) errors.push({ name: 'color', message: 'Required' })
  return errors
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	const response = await run(async () => {
		if (!event.data.id) {
			return await $fetch<IActionResult<null>>("/api/tag/create", {
				method: "POST",
				body: {
					name: event.data.name,
					code: event.data.code,
					color: event.data.color
				},
			});
		}
		return await $fetch<IActionResult<null>>("/api/tag/edit", {
			method: "POST",
			body: {
				id: event.data.id,
				name: event.data.name,
				code: event.data.code,
				color: event.data.color
			},
		});
	}, { pending: submitting, errorTitle: "Couldn't save tag" });

	if (response?.Success) {
		await refreshNuxtData();
		router.back();
	}
}

function setRandomColor() {
	formState.color = randomHexColor();
}

async function deleteTag() {
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/tag/delete", {
			method: "POST",
			body: {
				id: formState.id,
			},
		}),
		{ errorTitle: "Couldn't delete tag" }
	);

	if (!response) return;

	await refreshNuxtData();

	if (response.Success) {
		router.back();
	}
}

onMounted(async () => {
	if (!isExistingTag.value) {
		loading.value = false;
		return;
	}
	await run(async () => {
		const rawData = await $fetch<Tag>(`/api/tag/${route.params.id}`);
		formState.id = rawData.Id;
		formState.name = rawData.Name;
		formState.code = rawData.Code;
		// A color stored before the random one was padded can be too short to be
		// a color at all. Nothing rewrote those rows, but the form has to open on
		// something the picker can show and the API will take back.
		formState.color = isHexColor(rawData.Color) ? rawData.Color : randomHexColor();
	}, { pending: loading, errorTitle: "Couldn't load tag" });
});

</script>