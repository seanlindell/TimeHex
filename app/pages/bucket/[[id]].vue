<template>
	<div v-show="!loading">
		<UForm :validate="validate" :state="formState" @submit="onSubmit">
			<FormShell :title="formState.id ? 'Edit bucket' : 'New bucket'" description="A short code and a colour: both paint every entry in this bucket on the timeline.">
				<UFormField label="Name" name="name">
					<UInput v-model="formState.name" placeholder="Deep work" />
				</UFormField>
				<UFormField label="Code" name="code" help="Two to four characters, shown on every block.">
					<UInput v-model="formState.code" placeholder="DW" class="max-w-32" />
				</UFormField>
				<UFormField label="Colour" name="color">
					<div class="flex flex-wrap items-start gap-5">
						<UColorPicker v-model="formState.color" />
						<div class="flex flex-col gap-3">
							<div class="flex items-center gap-2 rounded-md border-l-[3px] px-3 py-2 text-sm" :style="previewStyle">
								<span class="display font-semibold" :style="{ color: formState.color ?? undefined }">{{ formState.code || "CODE" }}</span>
								<span class="text-highlighted">{{ formState.name || "Bucket name" }}</span>
							</div>
							<UButton size="sm" variant="outline" color="neutral" class="cursor-pointer self-start" icon="i-lucide-dices" @click="setRandomColor()">Random colour</UButton>
						</div>
					</div>
				</UFormField>

				<template #actions>
					<UButton :loading="submitting" class="cursor-pointer" type="submit">Save bucket</UButton>
					<UButton color="neutral" variant="ghost" class="cursor-pointer" @click="router.back()">Cancel</UButton>
				</template>

				<template v-if="isExistingBucket" #danger>
					<div class="flex flex-wrap items-center justify-between gap-3">
						<p class="text-sm text-muted">Delete this bucket. Its entries stay, but no new timer can use it. It can be restored from the Buckets page.</p>
						<ConfirmationPopup :title="'Delete bucket'" :body="'Delete this bucket? Existing entries keep it, but you will not be able to start new timers with it.'" @confirm="async () => await deleteBucket()">
							<UButton class="cursor-pointer" color="error" variant="outline" icon="i-lucide-trash-2">Delete bucket</UButton>
						</ConfirmationPopup>
					</div>
				</template>
			</FormShell>
		</UForm>
	</div>
</template>

<script lang="ts" setup>
import type { Bucket } from '~~/shared/types/service/Bucket';
import type { IActionResult } from '~~/shared/types/view/interfaces/IActionResult';
import type { FormError, FormSubmitEvent } from '@nuxt/ui'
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

const previewStyle = computed(() => ({
	borderLeftColor: formState.color ?? "var(--ui-border)",
	backgroundColor: formState.color ? `color-mix(in oklab, ${formState.color} var(--block-tint), var(--ui-bg))` : "var(--ui-bg-elevated)",
}));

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
