<template>
	<div v-show="!loading">
		<div class="m-4">
			<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<div class="text-2xl"> {{ formState.id ? "Edit Bucket" : "Create Bucket" }}</div>

				<UFormField label="Name" name="name" placeholder="Bucket Name" size="xl"> 
					<UInput v-model="formState.name" />
				</UFormField>
				<UFormField label="Code" name="code" placeholder="Bucket Code" size="xl">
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
					<ConfirmationPopup :title="'Delete Bucket'" :body="'Are you sure you want to delete this bucket? (Existing entries for this bucket will remain, but you will not be able to start new timers with this bucket)'" @confirm="async () => await deleteBucket()">
						<UButton v-if="isExistingBucket" size="xl" class="cursor-pointer" color="error">Delete</UButton>
					</ConfirmationPopup>
				</div>
			</UForm>
		</div>
	</div>
</template>

<script lang="ts" setup>
import type { Bucket } from '~~/shared/types/service/Bucket';
import type { IActionResult } from '~~/shared/types/view/interfaces/IActionResult';
import type { FormError, FormSubmitEvent } from '@nuxt/ui'
import { UColorPicker, UFormField } from '#components'
import { isHexColor, normalizeHexColor, randomHexColor } from '~~/shared/utils/color'
import { catalogCodeError, catalogColorError, catalogNameError } from '~~/shared/utils/catalogValidation'

const loading = ref(true);
const submitting = ref(false);

const { run, notifyError } = useApi();

const route = useRoute();
const router = useRouter();

const isExistingBucket = computed(() => route.params.id != undefined && route.params.id != null && route.params.id !== "");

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

// The same rules the server enforces, so a rejection is visible before the
// round trip rather than after it. The server is still the authority.
function validate(state: Partial<Schema>): FormError[] {
  const errors: FormError[] = []
  const nameError = catalogNameError(state.name)
  if (nameError) errors.push({ name: 'name', message: nameError })
  const codeError = catalogCodeError(state.code)
  if (codeError) errors.push({ name: 'code', message: codeError })
  const colorError = catalogColorError(state.color)
  if (colorError) errors.push({ name: 'color', message: colorError })
  return errors
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	const response = await run(async () => {
		if (!event.data.id) {
			return await $fetch<IActionResult<null>>("/api/bucket/create", {
				method: "POST",
				body: {
					name: event.data.name,
					code: event.data.code,
					color: event.data.color
				},
			});
		}
		return await $fetch<IActionResult<null>>("/api/bucket/edit", {
			method: "POST",
			body: {
				id: event.data.id,
				name: event.data.name,
				code: event.data.code,
				color: event.data.color
			},
		});
	}, { pending: submitting, errorTitle: "Couldn't save bucket" });

	if (response?.Success) {
		await refreshNuxtData();
		router.back();
	} else if (response != null) {
		// A rejected save is an HTTP 200, so surface the reason here — this is
		// how a client learns which field the server refused.
		notifyError(new Error(response.Message || "Please try again."), "Couldn't save bucket");
	}
}

function setRandomColor() {
	formState.color = randomHexColor();
}

async function deleteBucket() {
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/bucket/delete", {
			method: "POST",
			body: {
				id: formState.id,
			},
		}),
		{ errorTitle: "Couldn't delete bucket" }
	);

	if (!response) return;

	await refreshNuxtData();

	if (response.Success) {
		router.back();
	}
}

onMounted(async () => {
	if (!isExistingBucket.value) {
		loading.value = false;
		return;
	}
	await run(async () => {
		const rawData = await $fetch<Bucket>(`/api/bucket/${route.params.id}`);
		formState.id = rawData.Id;
		formState.name = rawData.Name;
		formState.code = rawData.Code;
		// A color stored before the random one was padded can be too short to be
		// a color at all. Nothing rewrote those rows, but the form has to open on
		// something the picker can show and the API will take back — which
		// includes a legacy alpha color, posted back unchanged, so saving a
		// rename doesn't quietly repaint the bucket.
		formState.color = normalizeHexColor(rawData.Color) ?? (isHexColor(rawData.Color) ? rawData.Color : randomHexColor());

		if (rawData.Deleted) {
			router.back();
		}
	}, { pending: loading, errorTitle: "Couldn't load bucket" });
});

</script>

<style></style>
