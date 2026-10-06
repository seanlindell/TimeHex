<template>
	<div v-if="!loading" class="max-w-[36rem]">
		<h1 class="display text-2xl md:text-3xl font-semibold text-highlighted">Settings</h1>

		<section aria-labelledby="profile-heading" class="mt-6">
			<h2 id="profile-heading" class="text-base font-semibold text-highlighted">Profile</h2>
			<UForm :validate="validate" :state="formState" class="mt-3 surface space-y-5 p-5 md:p-6" @submit="onSubmit">
				<div v-if="saveError !== null" role="alert">
					<UAlert title="Couldn't save settings" icon="i-lucide-triangle-alert" :description="saveError ?? ''" color="error" variant="subtle" />
				</div>

				<UFormField label="Name" name="username">
					<UInput v-model="formState.username" autocomplete="name" />
				</UFormField>
				<UFormField label="Email" name="email">
					<UInput v-model="formState.email" type="email" autocomplete="email" />
					<p v-if="!emailVerified && !providers.Email" class="mt-1.5 text-xs text-warning">
						This server has no email provider configured, so your email can't be verified and password reset is unavailable.
					</p>
					<p v-else-if="!emailVerificationSent && !emailVerified" class="mt-1.5 text-xs text-error">
						Not verified yet. Until it is, the password can't be changed or reset.
					</p>
					<p v-if="emailVerificationSent" class="mt-1.5 text-xs text-warning">
						A verification email is on its way. Check the inbox and the spam folder.
					</p>
					<p v-if="!emailVerificationSent && emailVerified" class="mt-1.5 flex items-center gap-1 text-xs text-primary">
						<UIcon name="i-lucide-check" class="size-3.5" aria-hidden="true" />Verified
					</p>
				</UFormField>
				<UFormField label="Timezone" name="timezone" help="Every day on the timeline and the calendar is a day in this zone.">
					<USelect v-model="formState.timezoneId" :items="timeZoneOptions" value-key="Id" label-key="Name" />
				</UFormField>
				<UFormField label="An entry that crosses midnight belongs to" name="entryOwnership">
					<USelect v-model="formState.entryOwnership" :items="entryBelongingOptions" value-key="value" label-key="label" />
				</UFormField>
				<UFormField label="Day completion on the month calendar" name="dayCompletionStyle" help="How each day's goal completion is drawn.">
					<USelect v-model="formState.dayCompletionStyle" :items="DAY_COMPLETION_STYLE_OPTIONS" value-key="value" label-key="label" />
				</UFormField>

				<div class="flex flex-wrap gap-3 pt-1">
					<UButton :loading="submitting" class="cursor-pointer" type="submit">Save settings</UButton>
					<UButton
						v-if="!emailVerified && providers.Email"
						:disabled="emailVerificationSent || (originalEmail != formState.email)"
						class="cursor-pointer"
						color="neutral"
						variant="outline"
						@click="startEmailVerification"
					>
						Verify email
					</UButton>
				</div>
			</UForm>
		</section>

		<section aria-labelledby="appearance-heading" class="mt-8">
			<h2 id="appearance-heading" class="text-base font-semibold text-highlighted">Appearance</h2>
			<div class="mt-3 surface flex items-center justify-between gap-4 p-5 md:p-6">
				<div>
					<p class="text-sm font-medium text-highlighted">{{ isDark ? "Dark mode" : "Light mode" }}</p>
					<p class="text-xs text-muted">Light is the default; dark follows the same layout.</p>
				</div>
				<ColorModeButton />
			</div>
		</section>

		<section aria-labelledby="signin-heading" class="mt-8">
			<h2 id="signin-heading" class="text-base font-semibold text-highlighted">Signing in</h2>
			<div class="mt-3 surface space-y-4 p-5 md:p-6">
				<div v-if="authError !== null" role="alert">
					<UAlert title="Couldn't change sign-in" icon="i-lucide-triangle-alert" :description="authError ?? ''" color="error" variant="subtle" />
				</div>
				<!-- Both the reset and the "add a password" flows are driven by an
				     emailed link, so neither is offered without an email provider. -->
				<p v-if="!providers.Email" class="text-sm text-warning">
					{{ loginMethods.password ? "Password reset" : "Adding password login" }} needs an email provider, which this server doesn't have configured.
				</p>
				<div v-else class="flex flex-wrap items-center justify-between gap-3">
					<p class="text-sm text-muted">{{ loginMethods.password ? "Change the password through an emailed link." : "Add a password through an emailed link." }}</p>
					<UButton class="cursor-pointer" color="neutral" variant="outline" :disabled="!emailVerified" @click="startPasswordReset">{{ loginMethods.password ? "Reset password" : "Add password login" }}</UButton>
				</div>
				<p v-if="passwordResetSent" class="text-xs text-warning">
					{{ passwordResetMessage || "A password reset email is on its way. Check the inbox and the spam folder." }}
				</p>
				<!-- Unlinking stays available even if the provider was later
				     unconfigured, so an account is never stuck linked to it. -->
				<div v-if="loginMethods.google || providers.Google || loginMethods.apple || providers.Apple" class="flex flex-wrap gap-3 border-t border-muted pt-4">
					<GoogleSignupButton v-if="loginMethods.google" :button-text="'Unlink Google account'" :link-url="null" @click="unlinkGoogle" />
					<GoogleSignupButton v-else-if="providers.Google" :button-text="'Link Google account'" :link-url="'/api/auth/googlelink'" />
					<AppleSignupButton v-if="loginMethods.apple" :button-text="'Unlink Apple account'" :link-url="null" @click="unlinkApple" />
					<AppleSignupButton v-else-if="providers.Apple" :button-text="'Link Apple account'" :link-url="'/api/auth/applelink'" />
				</div>
			</div>
		</section>

		<section aria-labelledby="api-heading" class="mt-8">
			<div class="flex items-baseline justify-between gap-3">
				<h2 id="api-heading" class="text-base font-semibold text-highlighted">API access</h2>
				<ULink href="/apidocumentation" class="text-sm font-medium text-primary hover:underline">API documentation</ULink>
			</div>
			<div class="mt-3 surface space-y-5 p-5 md:p-6">
				<div v-if="newKeyValue" class="rounded-md border border-warning/40 bg-warning/5 p-3">
					<p class="text-sm font-medium text-highlighted">Copy your new key now — it won't be shown again.</p>
					<p class="mt-1 select-all break-all font-mono text-sm text-highlighted">{{ newKeyValue }}</p>
				</div>

				<div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end">
					<UFormField label="New key">
						<UInput v-model="newKeyName" placeholder="e.g. Home server" />
					</UFormField>
					<UFormField label="Permission">
						<USelect v-model="newKeyPermission" :items="permissionOptions" value-key="value" label-key="label" />
					</UFormField>
					<UButton class="cursor-pointer" color="neutral" variant="outline" :disabled="!newKeyName" @click="createApiKey">Create</UButton>
				</div>

				<div>
					<p class="text-sm font-medium text-highlighted">Your keys</p>
					<p v-if="apiKeyList.length === 0" class="mt-1 text-sm text-muted">No API keys yet.</p>
					<div v-else class="mt-1 divide-y divide-muted">
						<div v-for="apiKey in apiKeyList" :key="apiKey.Id" class="flex items-center justify-between gap-4 py-2.5">
							<div class="min-w-0">
								<p class="truncate text-sm font-medium text-highlighted">{{ apiKey.Name }}</p>
								<p class="text-xs text-muted">{{ apiKey.Permission === 'edit' ? 'Full access' : 'Read only' }} · created {{ new Date(apiKey.CreatedAt).toLocaleDateString() }}</p>
							</div>
							<ConfirmationPopup title="Delete API key" :body="`Delete '${apiKey.Name}'? Anything using it stops working.`" @confirm="() => deleteKey(apiKey.Id)">
								<UButton color="error" variant="ghost" size="sm" icon="i-lucide-trash-2" class="cursor-pointer" :aria-label="`Delete API key ${apiKey.Name}`" />
							</ConfirmationPopup>
						</div>
					</div>
				</div>
			</div>
		</section>

		<section aria-labelledby="delete-heading" class="mt-10 border-t border-default pt-6">
			<h2 id="delete-heading" class="text-base font-semibold text-highlighted">Delete account</h2>
			<p class="mt-1 text-sm text-muted">
				Permanently deletes the account and everything in it: entries, buckets, goals, tags, reports and API keys. This cannot be undone.
			</p>
			<div class="mt-4 space-y-4">
				<div v-if="deleteError !== null" role="alert">
					<UAlert title="Couldn't delete the account" icon="i-lucide-triangle-alert" :description="deleteError ?? ''" color="error" variant="subtle" />
				</div>
				<div v-if="loginMethods.password" class="space-y-4">
					<UFormField label="Confirm your password">
						<UInput v-model="deletePassword" type="password" autocomplete="current-password" class="max-w-xs" />
					</UFormField>
					<ConfirmationPopup title="Delete account" body="Permanently delete your account and all of its data?" @confirm="deleteAccount">
						<UButton color="error" variant="outline" icon="i-lucide-trash-2" class="cursor-pointer" :disabled="!deletePassword" :loading="deleting">Delete account</UButton>
					</ConfirmationPopup>
				</div>
				<!-- A password-less account is confirmed by an emailed code, so
				     without an email provider there is nothing to offer here. -->
				<p v-else-if="!providers.Email" class="text-sm text-warning">
					Deleting an account that has no password is confirmed with an emailed code, and this server has no email provider configured. Ask its administrator to remove the account.
				</p>
				<div v-else class="space-y-4">
					<div>
						<UButton color="neutral" variant="outline" class="cursor-pointer" :disabled="deletionEmailSent" @click="startAccountDeletion">Email me a confirmation code</UButton>
					</div>
					<p v-if="deletionEmailSent" class="text-xs text-warning">
						A confirmation code has been sent to your email. Paste it below to delete your account.
					</p>
					<UFormField label="Confirmation code">
						<UInput v-model="deleteToken" class="max-w-xs" />
					</UFormField>
					<ConfirmationPopup title="Delete account" body="Permanently delete your account and all of its data?" @confirm="deleteAccount">
						<UButton color="error" variant="outline" icon="i-lucide-trash-2" class="cursor-pointer" :disabled="!deleteToken" :loading="deleting">Delete account</UButton>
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
		navigateTo("/today");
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
