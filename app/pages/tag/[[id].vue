<template>
	<div v-if="!loading">
		<UForm :validate="validate" :state="formState" @submit="onSubmit">
			<FormShell :title="formState.id ? 'Edit tag' : 'New tag'" description="A label that cuts across buckets. Attach it to entries and running timers, then query by it.">
				<UFormField label="Name" name="name">
					<UInput v-model="formState.name" placeholder="Deep focus" />
				</UFormField>
				<UFormField label="Code" name="code" help="Two to four characters, shown beside the entry.">
					<UInput v-model="formState.code" placeholder="DEEP" class="max-w-32" />
				</UFormField>
				<UFormField label="Colour" name="color">
					<div class="flex flex-wrap items-start gap-5">
						<UColorPicker v-model="formState.color" />
						<div class="flex flex-col gap-3">
							<span
								class="inline-flex items-center gap-1 self-start rounded-md px-1.5 py-0.5 text-xs font-semibold"
								:style="{ color: formState.color ?? 'var(--ui-text-muted)', backgroundColor: `color-mix(in oklab, ${formState.color ?? 'currentColor'} 12%, transparent)` }"
							>
								<UIcon name="i-lucide-tag" class="size-3" aria-hidden="true" />{{ formState.code || "CODE" }}
							</span>
							<UButton size="sm" variant="outline" color="neutral" class="cursor-pointer self-start" icon="i-lucide-dices" @click="setRandomColor()">Random colour</UButton>
						</div>
					</div>
				</UFormField>

				<template #actions>
					<UButton :loading="submitting" class="cursor-pointer" type="submit">Save tag</UButton>
					<UButton color="neutral" variant="ghost" class="cursor-pointer" @click="router.back()">Cancel</UButton>
				</template>

				<template v-if="isExistingTag" #danger>
					<div class="flex flex-wrap items-center justify-between gap-3">
						<p class="text-sm text-muted">Delete this tag. It is removed from every entry it was attached to.</p>
						<ConfirmationPopup :title="'Delete tag'" :body="'Delete this tag? It will be removed from any entries it has been attached to and permanently deleted.'" @confirm="async () => await deleteTag()">
							<UButton class="cursor-pointer" color="error" variant="outline" icon="i-lucide-trash-2">Delete tag</UButton>
						</ConfirmationPopup>
					</div>
				</template>
			</FormShell>
		</UForm>
	</div>
</template>

<script lang="ts" setup>
import type { Tag } from '~~/shared/types/service/Tag';
import type { IActionResult } from '~~/shared/types/view/interfaces/IActionResult';
import type { FormError, FormSubmitEvent } from '@nuxt/ui'
import { isHexColor, normalizeHexColor, randomHexColor } from '~~/shared/utils/color'
import { catalogIdentityErrors } from '~~/shared/utils/catalogValidation'
import type { CatalogIdentity } from '~~/shared/utils/catalogValidation'

const loading = ref(false);
const submitting = ref(false);

const { run, notifyError } = useApi();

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

// What the row held when the form opened, or null for a new one. The server
// lets a stored value back through unchanged even when it breaks a current
// rule, so the form has to as well — otherwise a tag written before the rules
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
	} else if (response != null) {
		// A rejected save is an HTTP 200, so surface the reason here — this is
		// how a client learns which field the server refused.
		notifyError(new Error(response.Message || "Please try again."), "Couldn't save tag");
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
		storedIdentity.value = { name: rawData.Name, code: rawData.Code, color: rawData.Color };
		// A color stored before the random one was padded can be too short to be
		// a color at all. Nothing rewrote those rows, but the form has to open on
		// something the picker can show and the API will take back — which
		// includes a legacy alpha color, posted back unchanged, so saving a
		// rename doesn't quietly repaint the bucket.
		formState.color = normalizeHexColor(rawData.Color) ?? (isHexColor(rawData.Color) ? rawData.Color : randomHexColor());
	}, { pending: loading, errorTitle: "Couldn't load tag" });
});

</script>
