<template>
	<div v-show="!loading" class="max-w-[36rem]">
		<PageHeader :title="formState.id ? 'Edit bucket' : 'New bucket'" subtitle="A bucket is what a timer runs in" />

		<UForm :validate="validate" :state="formState" class="surface p-5 md:p-6 flex flex-col gap-5" @submit="onSubmit">
			<CatalogPreviewTile :name="formState.name" :code="formState.code" :color="formState.color" />

			<UFormField label="Name" name="name" size="xl">
				<UInput v-model="formState.name" placeholder="Reading" class="w-full" />
			</UFormField>
			<UFormField label="Code" name="code" size="xl" help="Three or four letters, shown on the tile.">
				<UInput v-model="formState.code" placeholder="RDG" class="w-full sm:w-48" />
			</UFormField>
			<UFormField label="Colour" name="color" size="xl">
				<div class="flex flex-col gap-3">
					<UColorPicker v-model="formState.color" />
					<UButton size="sm" variant="outline" color="neutral" icon="i-lucide-dices" class="self-start" @click="setRandomColor()">Random colour</UButton>
				</div>
			</UFormField>

			<div class="flex items-center justify-between gap-3 border-t border-default pt-5 mt-1">
				<UButton :loading="submitting" size="lg" type="submit" icon="i-lucide-check">Save</UButton>
				<ConfirmationPopup confirm-label="Delete" :title="'Delete bucket'" :body="'Delete this bucket? Existing entries keep it, but you will not be able to start new timers in it.'" @confirm="async () => await deleteBucket()">
					<UButton v-if="isExistingBucket" size="lg" color="error" variant="outline" icon="i-lucide-trash-2">Delete</UButton>
				</ConfirmationPopup>
			</div>
		</UForm>
	</div>
</template>

<script lang="ts" setup>
import type { Bucket } from '~~/shared/types/service/Bucket';
import type { IActionResult } from '~~/shared/types/view/interfaces/IActionResult';
import type { FormError, FormSubmitEvent } from '@nuxt/ui'
import { UColorPicker, UFormField } from '#components'
import { isHexColor, normalizeHexColor, randomHexColor } from '~~/shared/utils/color'
import { catalogIdentityErrors } from '~~/shared/utils/catalogValidation'
import type { CatalogIdentity } from '~~/shared/utils/catalogValidation'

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

// What the row held when the form opened, or null for a new one. The server
// lets a stored value back through unchanged even when it breaks a current
// rule, so the form has to as well — otherwise a bucket written before the rules
// could not be renamed here without also being repainted or recoded.
const storedIdentity = ref<CatalogIdentity | null>(null)

// The same rules the server enforces, so a rejection is visible before the
// round trip rather than after it. The server is still the authority.
function validate(state: Partial<Schema>): FormError[] {
  const { errors } = catalogIdentityErrors(state, storedIdentity.value)
  return (['name', 'code', 'color'] as const)
    .filter((field) => errors[field] != null)
    .map((field) => ({ name: field, message: errors[field]! }))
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
		formState.color = randomHexColor();
		loading.value = false;
		return;
	}
	await run(async () => {
		const rawData = await $fetch<Bucket>(`/api/bucket/${route.params.id}`);
		formState.id = rawData.Id;
		formState.name = rawData.Name;
		formState.code = rawData.Code;
		storedIdentity.value = { name: rawData.Name, code: rawData.Code, color: rawData.Color };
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
