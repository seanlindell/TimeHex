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
					<USelect v-model="formState.timezoneId" :items="timeZoneOptions" value-key="id" label-key="name" class="min-w-80" />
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
		<div class="m-4 space-y-1.5">
			<div class="text-3xl">API Access</div>
			<ULink href="/apidocumentation">
				API Documentation
			</ULink>
			<div class="text-xs">
				If you generate an API key, copy it and keep it safe. You will not be able to see it again, and anyone with it will have access to your account.
			</div>

			<div class="flex flex-col gap-2 py-2">
				<div>
					<UButton size="xl" class="cursor-pointer" @click="newApiKey">
						Generate New API Key
					</UButton>
				</div>
				<div>
					<UButton size="xl" class="cursor-pointer" color="warning" @click="clearApiKey">
						Clear API Key
					</UButton>
				</div>
				<div class="text-2xl">
					{{ apiKeyResponse }}
				</div>
			</div>
		</div>
	</div>
</template>

<script lang="ts" setup>
import type { FormError, FormSubmitEvent } from "@nuxt/ui";
import type { dataSettingsType } from "~~/shared/types/dataSettings.interface";
import type { dataTimezoneType } from "~~/shared/types/dataTimezone.interface";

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
	submitting.value = true;
	const response = await $fetch(`/api/user/settings`, {
		method: "POST",
		body: {
			username: event.data.username,
			email: event.data.email,
			timeZoneId: event.data.timezoneId,
			entryFillType: event.data.entryOwnership,
		},
	});

	if (response.statusCode === 200) {
		submitting.value = false;
		navigateTo("/dashboard");
	}
	else {
		submitting.value = false;
		saveError.value = response.message;
	}
}

const timeZoneOptions = ref([{ id: 0, name: "Select a Timezone" }]);
const apiKeyResponse = ref("");

const entryBelongingOptions = 
[
	{ label: "The day the entry ends during", value: "end_time" },
	{ label: "The day the entry starts during", value: "start_time" },
	{ label: "Split the entry across the days", value: "split_time" }
]

onMounted(async () => {
	const currentUserSettings = await $fetch<dataSettingsType>(`/api/user/settings`);
	timeZoneOptions.value = await $fetch<dataTimezoneType[]>(`/api/utilities/timezones`);
	const loginMethodsResponse = await $fetch(`/api/auth/methods`);

	loginMethods.google = loginMethodsResponse.google;
	loginMethods.password = loginMethodsResponse.password;

	formState.username = currentUserSettings.username;
	formState.email = currentUserSettings.email;
	originalEmail.value = currentUserSettings.email;

	formState.timezoneId = currentUserSettings.timezone_id;
	formState.entryOwnership = currentUserSettings.entry_fill_type;
	
	emailVerified.value = currentUserSettings.emailVerified;
	loading.value = false;
});

async function newApiKey() {
	const response = await $fetch(`/api/user/newApiKey`, {
		method: "POST",
	});

	apiKeyResponse.value = "New API Key: " + response;
}

async function startEmailVerification() {
	const response = await $fetch(`/api/email/startVerification`, {
		method: "POST",
	});

	if (response.statusCode === 200) {
		emailVerificationSent.value = true;
	}
}

async function startPasswordReset() {
	const response = await $fetch(`/api/email/startResetPassword`, {
		method: "POST",
	});

	passwordResetSent.value = true;
	if (response.statusCode !== 200) {
		passwordResetMessage.value = response.message;
	}
}

async function clearApiKey() {
	const response = await $fetch(`/api/user/clearApiKey`, {
		method: "POST",
	});

	if (response.statusCode === 200) {
		apiKeyResponse.value = "API Key Cleared";
	} else {
		apiKeyResponse.value = "There was a problem, API Key not cleared";
	}
}
</script>

<style></style>
