<template>
	<div v-if="!loading" class="flex flex-col gap-4 max-w-[36rem]">
		<h1 class="text-xl font-semibold">Settings</h1>

		<UForm :validate="validate" :state="formState" @submit="onSubmit">
			<section class="panel p-4 flex flex-col gap-4" aria-labelledby="settings-account">
				<h2 id="settings-account" class="text-sm font-semibold">Account</h2>

				<div v-if="saveError !== null" role="alert">
					<UAlert title="Save Settings Error" icon="i-lucide-triangle-alert" :description="saveError ?? ''" color="error" variant="subtle" />
				</div>

				<UFormField label="Username" name="username">
					<UInput v-model="formState.username" class="w-full" />
				</UFormField>
				<UFormField label="Email" name="email">
					<UInput v-model="formState.email" class="w-full" />
					<div v-if="!emailVerified && !providers.Email" class="text-xs text-warning mt-1.5">
						This server has no email provider configured, so your email can't be verified and password reset is unavailable.
					</div>
					<div v-else-if="!emailVerificationSent && !emailVerified" class="text-xs text-error mt-1.5">
						Your email is not verified, you will not be able to change or reset your password.
					</div>
					<div v-if="emailVerificationSent" class="text-xs text-warning mt-1.5">
						You have been sent a verification email. Please check your inbox and spam folder.
					</div>
					<div v-if="!emailVerificationSent && emailVerified" class="text-xs text-success mt-1.5">
						Email is verified.
					</div>
				</UFormField>
				<UFormField label="Timezone" name="timezone">
					<USelect v-model="formState.timezoneId" :items="timeZoneOptions" value-key="Id" label-key="Name" class="w-full" />
				</UFormField>
				<UFormField label="Entry day ownership" name="entryOwnership" help="Which day an entry that crosses midnight belongs to.">
					<USelect v-model="formState.entryOwnership" :items="entryBelongingOptions" value-key="value" label-key="label" class="w-full" />
				</UFormField>
				<UFormField label="Day completion on the month grid" name="dayCompletionStyle" help="How each day's goal completion is drawn on the calendar.">
					<USelect v-model="formState.dayCompletionStyle" :items="DAY_COMPLETION_STYLE_OPTIONS" value-key="value" label-key="label" class="w-full" />
				</UFormField>

				<div class="flex flex-wrap gap-2 pt-1">
					<UButton :loading="submitting" type="submit">Save</UButton>
					<UButton
						v-if="!emailVerified && providers.Email"
						:disabled="emailVerificationSent || (originalEmail != formState.email)"
						color="neutral"
						variant="outline"
						@click="startEmailVerification"
					>
						Verify email
					</UButton>
				</div>
			</section>
		</UForm>

		<section class="panel p-4 flex flex-col gap-3" aria-labelledby="settings-appearance">
			<h2 id="settings-appearance" class="text-sm font-semibold">Appearance</h2>
			<div class="flex items-center gap-3">
				<ColorModeButton />
				<span class="text-sm">{{ isDark ? "Dark panel" : "Daylight panel" }}</span>
			</div>
		</section>

		<section class="panel p-4 flex flex-col gap-3" aria-labelledby="settings-auth">
			<h2 id="settings-auth" class="text-sm font-semibold">Authentication</h2>
			<div v-if="authError !== null" role="alert">
				<UAlert title="Authentication Settings Error" icon="i-lucide-triangle-alert" :description="authError ?? ''" color="error" variant="subtle" />
			</div>
			<!-- Both the reset and the "add a password" flows are driven by an
			     emailed link, so neither is offered without an email provider. -->
			<div v-if="!providers.Email" class="text-xs text-warning">
				{{ loginMethods.password ? "Password reset" : "Adding password login" }} needs an email provider, which this server doesn't have configured.
			</div>
			<div v-else-if="loginMethods.password">
				<UButton color="neutral" variant="outline" :disabled="!emailVerified" @click="startPasswordReset">Reset password</UButton>
			</div>
			<div v-else>
				<UButton color="neutral" variant="outline" :disabled="!emailVerified" @click="startPasswordReset">Add password login</UButton>
			</div>
			<div v-if="passwordResetSent" class="text-xs text-warning">
				{{ passwordResetMessage || "You have been sent a password reset email. Please check your inbox and spam folder." }}
			</div>
			<!-- Unlinking stays available even if the provider was later
			     unconfigured, so an account is never stuck linked to it. -->
			<div v-if="loginMethods.google">
				<GoogleSignupButton :button-text="'Unlink Google Account'" :link-url="null" @click="unlinkGoogle" />
			</div>
			<div v-else-if="providers.Google" class="flex items-center gap-2">
				<GoogleSignupButton :button-text="'Link Google Account'" :link-url="'/api/auth/googlelink'" />
			</div>
			<div v-if="loginMethods.apple">
				<AppleSignupButton :button-text="'Unlink Apple Account'" :link-url="null" @click="unlinkApple" />
			</div>
			<div v-else-if="providers.Apple" class="flex items-center gap-2">
				<AppleSignupButton :button-text="'Link Apple Account'" :link-url="'/api/auth/applelink'" />
			</div>
		</section>

		<section class="panel p-4 flex flex-col gap-3" aria-labelledby="settings-api">
			<div class="flex items-baseline justify-between gap-2">
				<h2 id="settings-api" class="text-sm font-semibold">API access</h2>
				<ULink href="/apidocumentation" class="text-xs text-primary hover:underline focus-ring rounded-sm">API documentation</ULink>
			</div>

			<div v-if="newKeyValue" class="panel-raised p-3 flex flex-col gap-1 border-primary/60">
				<div class="text-xs text-warning">Copy your new API key — it will not be shown again:</div>
				<div class="readout text-sm break-all select-all">{{ newKeyValue }}</div>
			</div>

			<div class="flex flex-col gap-2">
				<h3 class="text-xs text-muted">Create a key</h3>
				<div class="flex gap-2 items-end flex-wrap">
					<UFormField label="Name">
						<UInput v-model="newKeyName" placeholder="e.g. Home Server" class="min-w-44" />
					</UFormField>
					<UFormField label="Permission">
						<USelect v-model="newKeyPermission" :items="permissionOptions" value-key="value" label-key="label" class="min-w-36" />
					</UFormField>
					<UButton :disabled="!newKeyName" @click="createApiKey">Create</UButton>
				</div>
			</div>

			<div class="flex flex-col gap-2">
				<h3 class="text-xs text-muted">Your keys</h3>
				<div v-if="apiKeyList.length === 0" class="text-sm text-muted">No API keys yet.</div>
				<ul v-else class="panel-raised divide-y divide-muted">
					<li v-for="apiKey in apiKeyList" :key="apiKey.Id" class="flex items-center gap-4 justify-between px-3 py-2">
						<div class="min-w-0">
							<div class="text-sm text-highlighted truncate">{{ apiKey.Name }}</div>
							<div class="text-xs text-muted">{{ apiKey.Permission === 'edit' ? 'Full access' : 'Read only' }} · <span class="readout">{{ new Date(apiKey.CreatedAt).toLocaleDateString() }}</span></div>
						</div>
						<ConfirmationPopup title="Delete API Key" :body="`Are you sure you want to delete '${apiKey.Name}'?`" @confirm="() => deleteKey(apiKey.Id)">
							<UButton color="error" variant="outline" size="xs" icon="i-lucide-trash-2" aria-label="Delete key" />
						</ConfirmationPopup>
					</li>
				</ul>
			</div>
		</section>

		<section class="panel p-4 flex flex-col gap-3 border-error/50" aria-labelledby="settings-delete">
			<h2 id="settings-delete" class="text-sm font-semibold text-error">Delete account</h2>
			<p class="text-sm text-muted">
				Permanently delete your account and all of its data — entries, buckets, goals, tags, reports, and API keys. This cannot be undone.
			</p>
			<div v-if="deleteError !== null" role="alert">
				<UAlert title="Delete Account Error" icon="i-lucide-triangle-alert" :description="deleteError ?? ''" color="error" variant="subtle" />
			</div>
			<div v-if="loginMethods.password" class="flex flex-col gap-3">
				<UFormField label="Confirm your password">
					<UInput v-model="deletePassword" type="password" autocomplete="current-password" class="w-full" />
				</UFormField>
				<div>
					<ConfirmationPopup title="Delete Account" body="Are you sure you want to permanently delete your account and all of its data?" @confirm="deleteAccount">
						<UButton color="error" variant="outline" :disabled="!deletePassword" :loading="deleting">Delete account</UButton>
					</ConfirmationPopup>
				</div>
			</div>
			<!-- A password-less account is confirmed by an emailed code, so
			     without an email provider there is nothing to offer here. -->
			<div v-else-if="!providers.Email" class="text-xs text-warning">
				Deleting an account that has no password is confirmed with an emailed code, and this server has no email provider configured. Ask its administrator to remove the account.
			</div>
			<div v-else class="flex flex-col gap-3">
				<div>
					<UButton color="neutral" variant="outline" :disabled="deletionEmailSent" @click="startAccountDeletion">Email me a confirmation code</UButton>
				</div>
				<div v-if="deletionEmailSent" class="text-xs text-warning">
					A confirmation code has been sent to your email. Paste it below to delete your account.
				</div>
				<UFormField label="Confirmation code">
					<UInput v-model="deleteToken" class="w-full readout" />
				</UFormField>
				<div>
					<ConfirmationPopup title="Delete Account" body="Are you sure you want to permanently delete your account and all of its data?" @confirm="deleteAccount">
						<UButton color="error" variant="outline" :disabled="!deleteToken" :loading="deleting">Delete account</UButton>
					</ConfirmationPopup>
				</div>
			</div>
		</section>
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

// Instance-wide capabilities: linking a provider and every email-driven flow
// on this page are hidden when the integration behind them is unconfigured.
const { providers } = useAuthProviders();

const { run } = useApi();
const { refresh: refreshAccountTimezone } = useAccountTimezone();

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
	dayCompletionStyle: DayCompletionStyle;
}>({
	username: undefined,
	email: undefined,
	timezoneId: undefined,
	entryOwnership: undefined,
	dayCompletionStyle: DEFAULT_DAY_COMPLETION_STYLE,
});

const loginMethods = reactive<{
	google: boolean;
	apple: boolean;
	password: boolean;
}>({
	google: false,
	apple: false,
	password: false,
});

async function unlinkApple() {
	const response = await run(
		() => $fetch<IActionResult<null>>(`/api/auth/appleunlink`, { method: "POST" }),
		{ errorTitle: "Couldn't unlink Apple account" }
	);

	if (!response) return;

	if (response.Success) {
		loginMethods.apple = false;
		authError.value = null;
	}
	else {
		authError.value = response.Message;
	}
}

async function unlinkGoogle() {
	const response = await run(
		() => $fetch<IActionResult<null>>(`/api/auth/googleunlink`, { method: "POST" }),
		{ errorTitle: "Couldn't unlink Google account" }
	);

	if (!response) return;

	if (response.Success) {
		loginMethods.google = false;
		authError.value = null;
	}
	else {
		authError.value = response.Message;
	}
}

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
				dayCompletionStyle: event.data.dayCompletionStyle,
			},
		}),
		{ pending: submitting, errorTitle: "Couldn't save settings" }
	);

	if (!response) return;

	if (response.Success) {
		// The saved timezone is cached app-wide and survives this client-side
		// navigation, so re-read it before leaving — otherwise the dashboard
		// renders the old zone until a full reload.
		await refreshAccountTimezone();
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
	loginMethods.apple = loginMethodsResponse.Apple;
	loginMethods.password = loginMethodsResponse.Password;

	formState.username = currentUserSettings.Username;
	formState.email = currentUserSettings.Email;
	originalEmail.value = currentUserSettings.Email;

	formState.timezoneId = currentUserSettings.TimezoneId;
	formState.entryOwnership = currentUserSettings.EntryFillType;
	formState.dayCompletionStyle = currentUserSettings.DayCompletionStyle;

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

const { clear } = useUserSession();

const deleting = ref(false);
const deletePassword = ref("");
const deleteToken = ref("");
const deletionEmailSent = ref(false);
const deleteError = ref<string | null>(null);

async function startAccountDeletion() {
	const response = await run(
		() => $fetch<IActionResult<string | null>>(`/api/email/startAccountDeletion`, {
			method: "POST",
		}),
		{ errorTitle: "Couldn't send confirmation email" }
	);

	if (!response) return;

	if (response.Success) {
		deletionEmailSent.value = true;
		deleteError.value = null;
	}
	else {
		deleteError.value = response.ResponseObject ?? "Something went wrong sending the email.";
	}
}

async function deleteAccount() {
	const response = await run(
		() => $fetch<IActionResult<string | null>>(`/api/user/deleteAccount`, {
			method: "POST",
			body: loginMethods.password
				? { password: deletePassword.value }
				: { token: deleteToken.value },
		}),
		{ pending: deleting, errorTitle: "Couldn't delete account" }
	);

	if (!response) return;

	if (response.Success) {
		await clear();
		navigateTo("/login");
	}
	else {
		deleteError.value = response.ResponseObject ?? response.Message;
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
