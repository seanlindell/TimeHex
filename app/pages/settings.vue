<template>
	<div v-if="!loading">
		<div class="m-4">
			<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<div class="text-3xl">Settings</div>

				<div v-if="saveError !== null" class="my-4">
					<UAlert title="Save Settings Error" icon="mingcute:warning-line" :description="saveError ?? ''" color="error" variant="subtle" />
				</div>

				<UFormField label="Username" name="username" size="xl">
					<UInput v-model="formState.username" class="min-w-80" />
				</UFormField>
				<UFormField label="Email" name="email" size="xl">
					<div class="flex gap-4">
						<UInput v-model="formState.email" class="min-w-80" />
					</div>
					<div v-if="!emailVerificationSent &&!emailVerified" class="text-sm text-red-500">
						Your email is not verified, you will not be able to change or reset your password.
					</div>
					<div v-if="emailVerificationSent" class="text-sm text-yellow-500">
						You have been sent a verification email. Please check your inbox and spam folder.
					</div>
					<div v-if="!emailVerificationSent && emailVerified" class="text-sm text-green-500">
						Email is verified.
					</div>
				</UFormField>
				<UFormField label="Timezone" name="timezone" size="xl"> 
					<USelect v-model="formState.timezoneId" :items="timeZoneOptions" value-key="Id" label-key="Name" class="min-w-80" />
				</UFormField>
				<UFormField label="Entry Day Ownership" name="entryOwnership" size="xl">
					<USelect v-model="formState.entryOwnership" :items="entryBelongingOptions" value-key="value" label-key="label" class="min-w-80" />
				</UFormField>

				<div class="flex gap-4">
					<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
					<UButton 
						v-if="!emailVerified" 
						:disabled="emailVerificationSent || (originalEmail != formState.email)" 
						class="cursor-pointer" 
						color="secondary" 
						@click="startEmailVerification"
					>
						Verify Email
					</UButton>
				</div>
			</UForm>
		</div>
		<div class="m-4 space-y-4">
			<div class="text-3xl">Theme</div>
			<div class="flex gap-2 items-center">
				<ColorModeButton /> 
				<div class="text-2xl font-bold">{{ isDark ? "Dark Mode" : "Light Mode" }}</div>
			</div>
		</div>
		<div class="m-4 space-y-4">
			<div class="text-3xl">Authentication</div>
			<div v-if="authError !== null" class="my-4">
				<UAlert title="Authentication Settings Error" icon="mingcute:warning-line" :description="authError ?? ''" color="error" variant="subtle" />
			</div>
			<div v-if="loginMethods.password">
				<UButton class="cursor-pointer" size="xl" color="error" :disabled="!emailVerified" @click="startPasswordReset" >Reset Password</UButton>
			</div>
			<div v-else>
				<UButton class="cursor-pointer" size="xl" color="error" :disabled="!emailVerified" @click="startPasswordReset">Add Password Login</UButton>
			</div>
			<div v-if="passwordResetSent" class="text-sm text-yellow-500">
				{{ passwordResetMessage || "You have been sent a password reset email. Please check your inbox and spam folder." }}
			</div>
			<div v-if="loginMethods.google">
				<GoogleSignupButton :button-text="'Unlink Google Account'" :link-url="'/api/auth/googleunlink'" />
			</div>
			<div v-else class="flex items-center gap-2" >
				<GoogleSignupButton :button-text="'Link Google Account'" />
			</div>
		</div>
		<div class="m-4 space-y-4">
			<div class="text-3xl">API Access</div>
			<ULink href="/apidocumentation">
				API Documentation
			</ULink>

			<div v-if="newKeyValue" class="p-3 rounded border border-yellow-500 bg-yellow-50 dark:bg-yellow-950 space-y-1">
				<div class="text-sm font-semibold text-yellow-700 dark:text-yellow-300">Copy your new API key — it will not be shown again:</div>
				<div class="font-mono text-sm break-all select-all">{{ newKeyValue }}</div>
			</div>

			<div class="space-y-2">
				<div class="text-xl">Create New Key</div>
				<div class="flex gap-2 items-end flex-wrap">
					<UFormField label="Name">
						<UInput v-model="newKeyName" placeholder="e.g. Home Server" class="min-w-48" />
					</UFormField>
					<UFormField label="Permission">
						<USelect v-model="newKeyPermission" :items="permissionOptions" value-key="value" label-key="label" class="min-w-40" />
					</UFormField>
					<UButton class="cursor-pointer" :disabled="!newKeyName" @click="createApiKey">Create</UButton>
				</div>
			</div>

			<div class="space-y-2">
				<div class="text-xl">Your Keys</div>
				<div v-if="apiKeyList.length === 0" class="text-sm text-gray-500">No API keys yet.</div>
				<div v-for="apiKey in apiKeyList" :key="apiKey.Id" class="flex items-center gap-4 justify-between border rounded p-2 max-w-lg">
					<div>
						<div class="font-medium">{{ apiKey.Name }}</div>
						<div class="text-xs text-gray-500">{{ apiKey.Permission === 'edit' ? 'Full Access' : 'Read Only' }} · Created {{ new Date(apiKey.CreatedAt).toLocaleDateString() }}</div>
					</div>
					<ConfirmationPopup title="Delete API Key" :body="`Are you sure you want to delete '${apiKey.Name}'?`" @confirm="() => deleteKey(apiKey.Id)">
						<UButton color="error" size="sm" class="cursor-pointer">Delete</UButton>
					</ConfirmationPopup>
				</div>
			</div>
		</div>
	</div>
</template>

<script lang="ts" setup>
import type { FormError, FormSubmitEvent } from "@nuxt/ui";
import type { Timezone } from "~~/shared/types/service/Timezone";
import type { SettingsView } from "~~/shared/types/view/SettingsView";
import type { ApiKeyView } from "~~/shared/types/view/ApiKeyView";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import type { LoginMethodsView } from "~~/shared/types/view/LoginMethodsView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

const colorMode = useColorMode();

const isDark = computed({
  get() {
    return colorMode.value === 'dark'
  },
  set(_isDark) {
    colorMode.preference = _isDark ? 'dark' : 'light'
  }
})

const loading = ref(true);
const submitting = ref(false);

const { run } = useApi();

const emailVerified = ref(false);
const emailVerificationSent = ref(false);
const saveError = ref<string | null>(null);
const originalEmail = ref("");
const passwordResetSent = ref(false);
const passwordResetMessage = ref("");

const route = useRoute();
const query = route.query;
const authError = ref<string | null>(query.autherror as string || null);

const formState = reactive<{
	username: string | undefined;
	email: string | undefined;
	timezoneId: number | undefined;
	entryOwnership: string | undefined;
}>({
	username: undefined,
	email: undefined,
	timezoneId: undefined,
	entryOwnership: undefined,
});

const loginMethods = reactive<{
	google: boolean;
	password: boolean;
}>({
	google: false,
	password: false,
});

type Schema = typeof formState

function validate(state: Partial<Schema>): FormError[] {
  const errors = []
  if (!state.timezoneId) errors.push({ name: 'timezone', message: 'Required' })
  if (!state.entryOwnership) errors.push({ name: 'entryOwnership', message: 'Required' })
  return errors
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	const response = await run(
		() => $fetch<IActionResult<null>>(`/api/user/settings`, {
			method: "POST",
			body: {
				username: event.data.username,
				email: event.data.email,
				timeZoneId: event.data.timezoneId,
				entryFillType: event.data.entryOwnership,
			},
		}),
		{ pending: submitting, errorTitle: "Couldn't save settings" }
	);

	if (!response) return;

	if (response.Success) {
		navigateTo("/dashboard");
	}
	else {
		saveError.value = response.Message;
	}
}

const timeZoneOptions = ref<Timezone[]>([{ Id: 0, Name: "Select a Timezone" }]);

const newKeyValue = ref("");
const newKeyName = ref("");
const newKeyPermission = ref<"read_only" | "edit">("read_only");
const permissionOptions = [
	{ label: "Read Only", value: "read_only" },
	{ label: "Full Access", value: "edit" },
];
const apiKeyList = ref<ApiKeyView[]>([]);

const entryBelongingOptions = 
[
	{ label: "The day the entry ends during", value: "end_time" },
	{ label: "The day the entry starts during", value: "start_time" },
	{ label: "Split the entry across the days", value: "split_time" }
]

onMounted(() => run(async () => {
	const currentUserSettings = await $fetch<SettingsView>(`/api/user/settings`);
	timeZoneOptions.value = await $fetch<Timezone[]>(`/api/utilities/timezones`);
	const loginMethodsResponse = await $fetch<LoginMethodsView>(`/api/auth/methods`);

	loginMethods.google = loginMethodsResponse.Google;
	loginMethods.password = loginMethodsResponse.Password;

	formState.username = currentUserSettings.Username;
	formState.email = currentUserSettings.Email;
	originalEmail.value = currentUserSettings.Email;

	formState.timezoneId = currentUserSettings.TimezoneId;
	formState.entryOwnership = currentUserSettings.EntryFillType;

	emailVerified.value = currentUserSettings.EmailVerified;

	apiKeyList.value = await $fetch<ApiKeyView[]>(`/api/user/apikeys`);
}, { pending: loading, errorTitle: "Couldn't load settings" }));

async function createApiKey() {
	await run(async () => {
		const response = await $fetch<IActionResult<NewApiKeyView | null>>(`/api/user/newApiKey`, {
			method: "POST",
			body: { name: newKeyName.value, permission: newKeyPermission.value },
		});

		newKeyValue.value = response.ResponseObject?.Key ?? "";
		newKeyName.value = "";
		newKeyPermission.value = "read_only";
		apiKeyList.value = await $fetch<ApiKeyView[]>(`/api/user/apikeys`);
	}, { errorTitle: "Couldn't create API key" });
}

async function deleteKey(id: number) {
	const response = await run(
		() => $fetch<IActionResult<null>>(`/api/user/deleteApiKey`, {
			method: "POST",
			body: { id },
		}),
		{ errorTitle: "Couldn't delete API key" }
	);

	if (!response) return;

	apiKeyList.value = apiKeyList.value.filter(k => k.Id !== id);
}

async function startEmailVerification() {
	const response = await run(
		() => $fetch<IActionResult<string | null>>(`/api/email/startVerification`, {
			method: "POST",
		}),
		{ errorTitle: "Couldn't send verification email" }
	);

	if (response?.Success) {
		emailVerificationSent.value = true;
	}
}

async function startPasswordReset() {
	const response = await run(
		() => $fetch<IActionResult<string | null>>(`/api/email/startResetPassword`, {
			method: "POST",
		}),
		{ errorTitle: "Couldn't start password reset" }
	);

	if (!response) return;

	passwordResetSent.value = true;
	if (!response.Success) {
		passwordResetMessage.value = response.ResponseObject ?? "";
	}
}

</script>

<style></style>
