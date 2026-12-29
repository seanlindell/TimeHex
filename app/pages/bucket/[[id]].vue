<template>
	<div v-if="loadState === 'ready'">
		<div>
			<UForm :validate="validate" :state="formState" class="max-w-4xl" @submit="onSubmit">
				<h1 class="display text-3xl md:text-4xl text-highlighted">{{ formState.id ? "Edit Bucket" : "Create Bucket" }}</h1>

				<div class="panel p-5 sm:p-7 mt-6">
					<div class="grid gap-8 md:grid-cols-[minmax(0,1fr)_15rem]">
						<div class="space-y-6 min-w-0">
							<UFormField label="Name" name="name" placeholder="Bucket Name" size="xl">
								<UInput v-model="formState.name" class="w-full" />
							</UFormField>
							<UFormField label="Code" name="code" placeholder="Bucket Code" size="xl">
								<UInput v-model="formState.code" class="w-full" />
							</UFormField>
							<UFormField label="Color" name="color" size="xl">
								<CatalogColorField v-model="formState.color" />
							</UFormField>
						</div>
						<CatalogPreview :code="formState.code" :name="formState.name" :color="formState.color" class="order-first md:order-none max-w-60 md:max-w-none" />
					</div>
					<div class="flex items-center justify-between gap-3 mt-6 pt-5 border-t border-default">
						<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
						<ConfirmationPopup :title="'Delete Bucket'" :body="'Are you sure you want to delete this bucket? (Existing entries for this bucket will remain, but you will not be able to start new timers with this bucket)'" @confirm="async () => await deleteBucket()">
							<UButton v-if="formState.id" :disabled="submitting" size="xl" class="cursor-pointer" color="error" variant="outline" icon="i-lucide-trash-2">Delete</UButton>
						</ConfirmationPopup>
					</div>
				</div>
			</UForm>
		</div>
	</div>
	<div v-else-if="loadState === 'missing' || loadState === 'error'" class="space-y-4">
		<h1 class="display text-3xl md:text-4xl text-highlighted">{{ loadState === 'missing' ? 'Bucket not found' : "Couldn't load bucket" }}</h1>
		<UButton to="/buckets" variant="subtle" color="neutral">Back to buckets</UButton>
	</div>
	<h1 v-else class="sr-only">Loading Bucket</h1>
</template>

<script lang="ts" setup>
import type { Bucket } from '~~/shared/types/service/Bucket';
import type { IActionResult } from '~~/shared/types/view/interfaces/IActionResult';
import type { FormError, FormSubmitEvent } from '@nuxt/ui'
import { isHexColor, normalizeHexColor, randomHexColor } from '~~/shared/utils/color'
import { catalogIdentityErrors } from '~~/shared/utils/catalogValidation'
import type { CatalogIdentity } from '~~/shared/utils/catalogValidation'
import { changedCatalogFields } from '~/utils/changedCatalogFields'

const loadState = ref<"loading" | "ready" | "missing" | "error">("loading");
const submitting = ref(false);

const { run, notifyError } = useApi();

const route = useRoute();
const returnFromForm = useFormReturn();

const isExistingBucket = computed(() => route.params.id != undefined && route.params.id != null && route.params.id !== "");

useHead({
	title: () => (loadState.value === "missing" ? "Bucket not found" : isExistingBucket.value ? "Edit Bucket" : "Create Bucket"),
});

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
// What the form opened showing, to tell which fields the user changed.
let openedIdentity: Partial<CatalogIdentity> | null = null

// The same rules the server enforces, so a rejection is visible before the
// round trip rather than after it. The server is still the authority.
function validate(state: Partial<Schema>): FormError[] {
  const { errors } = catalogIdentityErrors(state, storedIdentity.value)
  return (['name', 'code', 'color'] as const)
    .filter((field) => errors[field] != null)
    .map((field) => ({ name: field, message: errors[field]! }))
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	if (submitting.value) return;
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
		// Only the fields changed here: the server keeps an omitted one as
		// stored, so a rename cannot put back a color changed on another device
		// while this form was open.
		return await $fetch<IActionResult<null>>("/api/bucket/edit", {
			method: "POST",
			body: {
				id: event.data.id,
				...changedCatalogFields(event.data, openedIdentity),
			},
		});
	}, { pending: submitting, errorTitle: "Couldn't save bucket" });

	if (response?.Success) {
		submitting.value = true;
		await refreshNuxtData();
		await returnFromForm("/buckets");
	} else if (response != null) {
		// A rejected save is an HTTP 200, so surface the reason here — this is
		// how a client learns which field the server refused.
		notifyError(response.Message || "Please try again.", "Couldn't save bucket");
	}
}

async function deleteBucket() {
	if (submitting.value) return;
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/bucket/delete", {
			method: "POST",
			body: {
				id: formState.id,
			},
		}),
		{ pending: submitting, errorTitle: "Couldn't delete bucket" }
	);

	if (response?.Success) {
		submitting.value = true;
		await refreshNuxtData();
		await returnFromForm("/buckets");
	}
}

onMounted(async () => {
	if (!isExistingBucket.value) {
		loadState.value = "ready";
		return;
	}
	loadState.value = await run(async () => {
		const rawData = await $fetch<Bucket | null>(`/api/bucket/${route.params.id}`);
		if (rawData == null) return "missing";
		if (rawData.Deleted) {
			await returnFromForm("/buckets");
			return "loading";
		}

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
		openedIdentity = { name: formState.name, code: formState.code, color: formState.color };

		return "ready";
	}, { errorTitle: "Couldn't load bucket" }) ?? "error";
});

</script>

<style></style>
