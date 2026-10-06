<template>
	<div v-if="!loading" class="max-w-[36rem]">
		<PageHeader title="Settings" subtitle="Your account, your days, your keys" />

		<div class="flex flex-col gap-6">
			<section class="surface p-5 md:p-6" aria-labelledby="profile-heading">
				<h2 id="profile-heading" class="text-lg font-semibold text-highlighted mb-4">Profile</h2>
				<UForm :validate="validate" :state="formState" class="flex flex-col gap-5" @submit="onSubmit">
					<div v-if="saveError !== null" role="alert">
						<UAlert title="Couldn't save settings" icon="i-lucide-triangle-alert" :description="saveError ?? ''" color="error" variant="subtle" />
					</div>

					<UFormField label="Name" name="username" size="xl">
						<UInput v-model="formState.username" class="w-full" autocomplete="name" />
					</UFormField>
					<UFormField label="Email" name="email" size="xl">
						<UInput v-model="formState.email" class="w-full" type="email" autocomplete="email" />
						<template #help>
							<span v-if="!emailVerified && !providers.Email" class="text-warning">This server has no email provider configured, so your email can't be verified and password reset is unavailable.</span>
							<span v-else-if="!emailVerificationSent && !emailVerified" class="text-error">Not verified yet — you won't be able to change or reset your password until it is.</span>
							<span v-else-if="emailVerificationSent" class="text-warning">Verification email sent. Check your inbox and spam folder.</span>
							<span v-else class="text-primary">Verified.</span>
						</template>
					</UFormField>
					<UFormField label="Timezone" name="timezone" size="xl" help="Days are cut at midnight in this zone.">
						<USelect v-model="formState.timezoneId" :items="timeZoneOptions" value-key="Id" label-key="Name" class="w-full" />
					</UFormField>
					<UFormField label="An entry across midnight belongs to" name="entryOwnership" size="xl">
						<USelect v-model="formState.entryOwnership" :items="entryBelongingOptions" value-key="value" label-key="label" class="w-full" />
					</UFormField>
					<UFormField label="Day completion on the month calendar" name="dayCompletionStyle" size="xl" help="How each day's goal completion is drawn.">
						<USelect v-model="formState.dayCompletionStyle" :items="DAY_COMPLETION_STYLE_OPTIONS" value-key="value" label-key="label" class="w-full" />
					</UFormField>

					<div class="flex flex-wrap items-center gap-3 border-t border-default pt-5">
						<UButton :loading="submitting" size="lg" type="submit" icon="i-lucide-check">Save</UButton>
						<UButton
							v-if="!emailVerified && providers.Email"
							:disabled="emailVerificationSent || (originalEmail != formState.email)"
							size="lg"
							color="neutral"
							variant="outline"
							icon="i-lucide-mail-check"
							@click="startEmailVerification"
						>
							Verify email
						</UButton>
					</div>
				</UForm>
			</section>

			<section class="surface p-5 md:p-6" aria-labelledby="appearance-heading">
				<h2 id="appearance-heading" class="text-lg font-semibold text-highlighted mb-1">Appearance</h2>
				<p class="text-sm text-muted mb-4">Both modes are designed; pick the one your eyes prefer.</p>
				<ClientOnly>
					<div class="inline-flex rounded-full border border-default bg-elevated p-1" role="group" aria-label="Colour mode">
						<button
							v-for="option in colorModeOptions"
							:key="option.value"
							type="button"
							class="inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-medium cursor-pointer transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
							:class="colorMode.preference === option.value ? 'paint-brand' : 'text-muted hover:text-default'"
							:aria-pressed="colorMode.preference === option.value"
							@click="colorMode.preference = option.value"
						>
							<UIcon :name="option.icon" class="size-4" aria-hidden="true" />
							{{ option.label }}
						</button>
					</div>
				</ClientOnly>
			</section>

			<section class="surface p-5 md:p-6" aria-labelledby="auth-heading">
				<h2 id="auth-heading" class="text-lg font-semibold text-highlighted mb-4">Signing in</h2>
				<div class="flex flex-col gap-4">
					<div v-if="authError !== null" role="alert">
						<UAlert title="Couldn't change sign-in settings" icon="i-lucide-triangle-alert" :description="authError ?? ''" color="error" variant="subtle" />
					</div>
					<!-- Both the reset and the "add a password" flows are driven by an
					     emailed link, so neither is offered without an email provider. -->
					<p v-if="!providers.Email" class="text-sm text-warning">
						{{ loginMethods.password ? "Password reset" : "Adding password login" }} needs an email provider, which this server doesn't have configured.
					</p>
					<div v-else>
						<UButton size="lg" color="neutral" variant="outline" icon="i-lucide-key-round" :disabled="!emailVerified" @click="startPasswordReset">
							{{ loginMethods.password ? "Reset password" : "Add password login" }}
						</UButton>
					</div>
					<p v-if="passwordResetSent" class="text-sm text-warning">
						{{ passwordResetMessage || "You have been sent a password reset email. Please check your inbox and spam folder." }}
					</p>
					<!-- Unlinking stays available even if the provider was later
					     unconfigured, so an account is never stuck linked to it. -->
					<div v-if="loginMethods.google">
						<GoogleSignupButton :button-text="'Unlink Google account'" :link-url="null" @click="unlinkGoogle" />
					</div>
					<div v-else-if="providers.Google">
						<GoogleSignupButton :button-text="'Link Google account'" :link-url="'/api/auth/googlelink'" />
					</div>
					<div v-if="loginMethods.apple">
						<AppleSignupButton :button-text="'Unlink Apple account'" :link-url="null" @click="unlinkApple" />
					</div>
					<div v-else-if="providers.Apple">
						<AppleSignupButton :button-text="'Link Apple account'" :link-url="'/api/auth/applelink'" />
					</div>
				</div>
			</section>

			<section class="surface p-5 md:p-6" aria-labelledby="api-heading">
				<div class="flex items-center justify-between gap-3 mb-4">
					<h2 id="api-heading" class="text-lg font-semibold text-highlighted">API access</h2>
					<ULink href="/apidocumentation" class="text-sm font-medium text-primary hover:underline underline-offset-2">Documentation</ULink>
				</div>

				<div v-if="newKeyValue" class="rounded-tile border border-warning/50 bg-warning/10 p-4 mb-4" role="status">
					<div class="text-sm font-semibold text-highlighted">Copy your new key now — it won't be shown again.</div>
					<div class="font-mono text-sm break-all select-all mt-1">{{ newKeyValue }}</div>
				</div>

				<div class="flex flex-col gap-3">
					<div class="flex flex-wrap items-end gap-3">
						<UFormField label="Key name" size="lg" class="flex-1 min-w-40">
							<UInput v-model="newKeyName" placeholder="e.g. Home server" class="w-full" />
						</UFormField>
						<UFormField label="Permission" size="lg" class="min-w-40">
							<USelect v-model="newKeyPermission" :items="permissionOptions" value-key="value" label-key="label" class="w-full" />
						</UFormField>
						<UButton size="lg" :disabled="!newKeyName" icon="i-lucide-plus" @click="createApiKey">Create</UButton>
					</div>

					<ul v-if="apiKeyList.length > 0" class="flex flex-col gap-2 mt-2">
						<li v-for="apiKey in apiKeyList" :key="apiKey.Id" class="flex items-center gap-3 rounded-full border border-default pl-4 pr-2 py-2">
							<UIcon name="i-lucide-key-round" class="size-4 text-muted shrink-0" aria-hidden="true" />
							<div class="min-w-0 flex-1">
								<div class="text-sm font-medium text-highlighted truncate">{{ apiKey.Name }}</div>
								<div class="text-xs text-muted">{{ apiKey.Permission === 'edit' ? 'Full access' : 'Read only' }} · created {{ new Date(apiKey.CreatedAt).toLocaleDateString() }}</div>
							</div>
							<ConfirmationPopup confirm-label="Delete" title="Delete API key" :body="`Delete '${apiKey.Name}'? Anything using it will stop working.`" @confirm="() => deleteKey(apiKey.Id)">
								<UButton color="error" variant="ghost" size="sm" icon="i-lucide-trash-2" square :aria-label="`Delete key ${apiKey.Name}`" />
							</ConfirmationPopup>
						</li>
					</ul>
					<p v-else class="text-sm text-muted">No API keys yet.</p>
				</div>
			</section>

			<section class="rounded-tile border border-error/40 p-5 md:p-6" aria-labelledby="delete-heading">
				<h2 id="delete-heading" class="text-lg font-semibold text-error mb-1">Delete account</h2>
				<p class="text-sm text-muted mb-4">
					Permanently deletes your account and all of its data: entries, buckets, goals, tags, reports and API keys. This cannot be undone.
				</p>
				<div v-if="deleteError !== null" class="mb-4" role="alert">
					<UAlert title="Couldn't delete the account" icon="i-lucide-triangle-alert" :description="deleteError ?? ''" color="error" variant="subtle" />
				</div>
				<div v-if="loginMethods.password" class="flex flex-col gap-4">
					<UFormField label="Confirm your password" size="xl">
						<UInput v-model="deletePassword" type="password" autocomplete="current-password" class="w-full" />
					</UFormField>
					<ConfirmationPopup title="Delete account" body="Permanently delete your account and all of its data?" confirm-label="Delete my account" @confirm="deleteAccount">
						<UButton color="error" variant="outline" size="lg" icon="i-lucide-trash-2" class="self-start" :disabled="!deletePassword" :loading="deleting">Delete account</UButton>
					</ConfirmationPopup>
				</div>
				<!-- A password-less account is confirmed by an emailed code, so
				     without an email provider there is nothing to offer here. -->
				<p v-else-if="!providers.Email" class="text-sm text-warning">
					Deleting an account that has no password is confirmed with an emailed code, and this server has no email provider configured. Ask its administrator to remove the account.
				</p>
				<div v-else class="flex flex-col gap-4">
					<div>
						<UButton color="neutral" variant="outline" size="lg" icon="i-lucide-mail" :disabled="deletionEmailSent" @click="startAccountDeletion">Email me a confirmation code</UButton>
					</div>
					<p v-if="deletionEmailSent" class="text-sm text-warning">
						A confirmation code has been sent to your email. Paste it below to delete your account.
					</p>
					<UFormField label="Confirmation code" size="xl">
						<UInput v-model="deleteToken" class="w-full" />
					</UFormField>
					<ConfirmationPopup title="Delete account" body="Permanently delete your account and all of its data?" confirm-label="Delete my account" @confirm="deleteAccount">
						<UButton color="error" variant="outline" size="lg" icon="i-lucide-trash-2" class="self-start" :disabled="!deleteToken" :loading="deleting">Delete account</UButton>
					</ConfirmationPopup>
				</div>
			</section>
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

const colorModeOptions = [
	{ value: "light", label: "Light", icon: "i-lucide-sun" },
	{ value: "dark", label: "Dark", icon: "i-lucide-moon" },
	{ value: "system", label: "System", icon: "i-lucide-monitor" },
];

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
		// navigation, so re-read it before leaving — otherwise Home renders the
		// old zone until a full reload.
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
	{ label: "Read only", value: "read_only" },
	{ label: "Full access", value: "edit" },
];
const apiKeyList = ref<ApiKeyView[]>([]);

const entryBelongingOptions =
[
	{ label: "The day it ends in", value: "end_time" },
	{ label: "The day it starts in", value: "start_time" },
	{ label: "Both days, split at midnight", value: "split_time" }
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
