<template>
	<div v-if="!loading">
		<div class="m-4">
			<UForm method="post" :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<h1 class="text-3xl">Settings</h1>

				<div v-if="saveError !== null" class="my-4" role="alert">
					<UAlert title="Save Settings Error" icon="i-lucide-triangle-alert" :description="saveError ?? ''" color="error" variant="subtle" />
				</div>

				<UFormField label="Username" name="username" size="xl">
					<UInput v-model="formState.username" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<UFormField label="Email" name="email" size="xl">
					<div class="flex gap-4">
						<UInput v-model="formState.email" type="email" autocomplete="email" class="w-full sm:w-auto sm:min-w-80" />
					</div>
					<div v-if="!emailVerified && !providers.Email" class="text-sm text-warning">
						This server has no email provider configured, so your email can't be verified and password reset is unavailable.
					</div>
					<div v-else-if="!emailVerificationSent && !emailVerified" class="text-sm text-red-500">
						Your email is not verified. Verify it so this address is confirmed as yours.
					</div>
					<div v-if="emailVerificationSent" class="text-sm text-warning">
						You have been sent a verification email. Please check your inbox and spam folder.
					</div>
					<div v-if="emailVerificationError !== null" class="mt-2" role="alert">
						<UAlert title="Verification Email Error" icon="i-lucide-triangle-alert" :description="emailVerificationError" color="error" variant="subtle" />
					</div>
					<div v-if="!emailVerificationSent && emailVerified" class="text-sm text-green-500">
						Email is verified.
					</div>
					<!-- An email change waits for the new address to confirm it (#319). -->
					<div v-if="pendingEmail" class="mt-2 flex flex-wrap items-center gap-3 text-sm text-warning">
						<span>
							Waiting for {{ pendingEmail }} to confirm the change. Until then your email stays {{ originalEmail }}.
							The link we sent expires {{ pendingEmailExpiry }}.
						</span>
						<UButton size="sm" color="neutral" variant="outline" class="cursor-pointer" :loading="cancellingEmailChange" @click="cancelEmailChange">
							Cancel email change
						</UButton>
					</div>
				</UFormField>
				<!-- The email is where password resets go, so changing it asks for the
				     current password (an account without one signs in again instead). -->
				<UFormField
					v-if="emailChanged && loginMethods.password"
					label="Current Password"
					name="currentPassword"
					size="xl"
					help="Required to change your email address. The change waits until the new address confirms it."
				>
					<UInput v-model="formState.currentPassword" type="password" autocomplete="current-password" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<div v-else-if="emailChanged && canSignBackIn" class="text-sm text-warning">
					Your account has no password, so changing its email needs a recent sign-in: if saving is refused, sign out, sign in again, and change it within 10 minutes.
				</div>
				<div v-else-if="emailChanged" role="alert" class="text-sm text-error">
					Your account has no password, and the service it signs in with isn't available on this server right now, so
					don't sign out to change the email: you may not be able to sign back in. If saving is refused, ask the
					server's administrator.
				</div>
				<UFormField label="Timezone" name="timezone" size="xl"> 
					<USelect v-model="formState.timezoneId" :items="timeZoneOptions" value-key="Id" label-key="Name" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<UFormField label="Clock" name="clockFormat" size="xl" help="How times of day are shown and typed on the website and in the browser extension. The phone apps follow your device.">
					<USelect v-model="formState.clockFormat" :items="CLOCK_FORMAT_OPTIONS" value-key="value" label-key="label" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<UFormField label="Entry Day Ownership" name="entryOwnership" size="xl">
					<USelect v-model="formState.entryOwnership" :items="entryBelongingOptions" value-key="value" label-key="label" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<UFormField label="Forgotten timer reminder" name="forgottenTimerHours" size="xl" help="Remind after this many hours or at local midnight. Keep going snoozes until the next interval. Off disables both reminders.">
					<USelect v-model="formState.forgottenTimerHours" :items="timerReminderOptions" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<UFormField label="Day Completion on the Month Report" name="dayCompletionStyle" size="xl" help="How each day's goal completion is drawn on the calendar.">
					<USelect v-model="formState.dayCompletionStyle" :items="DAY_COMPLETION_STYLE_OPTIONS" value-key="value" label-key="label" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>

				<div class="flex gap-4">
					<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
					<UButton
						v-if="!emailVerified && providers.Email"
						:disabled="emailVerificationSent || emailChanged"
						:loading="sendingVerification"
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
			<h2 class="text-3xl">Theme</h2>
			<div class="flex gap-2 items-center">
				<ColorModeButton /> 
				<div class="text-2xl font-bold">{{ isDark ? "Dark Mode" : "Light Mode" }}</div>
			</div>
		</div>
		<div class="m-4 space-y-4">
			<h2 class="text-3xl">Authentication</h2>
			<div v-if="authError !== null" class="my-4" role="alert">
				<UAlert title="Authentication Settings Error" icon="i-lucide-triangle-alert" :description="authError ?? ''" color="error" variant="subtle" />
			</div>
			<!-- Both the reset and the "add a password" flows are driven by an
			     emailed link, so neither is offered without an email provider. -->
			<div v-if="!providers.Email" class="text-sm text-warning">
				{{ loginMethods.password ? "Password reset" : "Adding password login" }} needs an email provider, which this server doesn't have configured.
			</div>
			<div v-else-if="loginMethods.password">
				<UButton class="cursor-pointer" size="xl" color="error" @click="startPasswordReset" >Reset Password</UButton>
			</div>
			<div v-else>
				<UButton class="cursor-pointer" size="xl" color="error" @click="startPasswordReset">Add Password Login</UButton>
			</div>
			<div v-if="passwordResetSent" class="text-sm text-warning">
				{{ passwordResetMessage || "You have been sent a password reset email. Please check your inbox and spam folder." }}
			</div>
			<!-- Changing the password needs no email (#287): the current password
			     is the proof. It signs out every other browser. -->
			<form v-if="loginMethods.password" method="post" class="space-y-2" novalidate @submit.prevent="changePassword">
				<h3 class="text-xl">Change Password</h3>
				<UFormField label="Current Password" name="changeCurrentPassword" size="xl">
					<UInput v-model="changePasswordState.current" type="password" autocomplete="current-password" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<UFormField label="New Password" name="changeNewPassword" size="xl" :help="`At least ${PASSWORD_MIN_LENGTH} characters.`">
					<UInput v-model="changePasswordState.next" type="password" autocomplete="new-password" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<UFormField label="Retype New Password" name="changeRetypePassword" size="xl">
					<UInput v-model="changePasswordState.retype" type="password" autocomplete="new-password" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<div v-if="changePasswordError !== null" role="alert">
					<UAlert title="Change Password Error" icon="i-lucide-triangle-alert" :description="changePasswordError ?? ''" color="error" variant="subtle" />
				</div>
				<div v-if="passwordChanged" role="status" class="text-sm text-primary">
					Password changed. Every other browser has been signed out.
				</div>
				<UButton class="cursor-pointer" size="xl" type="submit" :loading="changingPassword">Change Password</UButton>
			</form>
			<!-- Unlinking stays available even if the provider was later
			     unconfigured, so an account is never stuck linked to it. -->
			<div v-if="loginMethods.google">
				<GoogleSignupButton :button-text="'Unlink Google Account'" :link-url="null" @click="unlinkGoogle" />
			</div>
			<div v-else-if="providers.Google" class="flex items-center gap-2" >
				<GoogleSignupButton :button-text="'Link Google Account'" :link-url="'/api/auth/googlelink'" />
			</div>
			<div v-if="loginMethods.apple">
				<AppleSignupButton :button-text="'Unlink Apple Account'" :link-url="null" @click="unlinkApple" />
			</div>
			<div v-else-if="providers.Apple" class="flex items-center gap-2" >
				<AppleSignupButton :button-text="'Link Apple Account'" :link-url="'/api/auth/applelink'" />
			</div>
		</div>
		<div class="m-4 space-y-4">
			<h2 class="text-3xl">API Access</h2>
			<ULink href="/apidocumentation">
				API Documentation
			</ULink>

			<div v-if="newKeyValue" class="p-3 rounded border border-yellow-500 bg-yellow-50 dark:bg-yellow-950 space-y-1">
				<div class="text-sm font-semibold text-yellow-700 dark:text-yellow-300">Copy your new API key — it will not be shown again:</div>
				<div class="font-mono text-sm break-all select-all">{{ newKeyValue }}</div>
			</div>

			<div class="space-y-2">
				<h3 class="text-xl">Create New Key</h3>
				<div v-if="apiKeyError !== null" role="alert">
					<UAlert title="API Key Error" icon="i-lucide-triangle-alert" :description="apiKeyError" color="error" variant="subtle" />
				</div>
				<div class="flex gap-2 items-end flex-wrap">
					<UFormField label="Name" class="w-full sm:w-auto">
						<UInput v-model="newKeyName" placeholder="e.g. Home Server" class="w-full sm:w-auto sm:min-w-48" />
					</UFormField>
					<UFormField label="Permission" class="w-full sm:w-auto">
						<USelect v-model="newKeyPermission" :items="permissionOptions" value-key="value" label-key="label" class="w-full sm:w-auto sm:min-w-40" />
					</UFormField>
					<UButton class="cursor-pointer" :disabled="!newKeyName.trim()" @click="createApiKey">Create</UButton>
				</div>
			</div>

			<div class="space-y-2">
				<h3 class="text-xl">Your Keys</h3>
				<div v-if="apiKeyList.length === 0" class="text-sm text-muted">No API keys yet.</div>
				<div v-for="apiKey in apiKeyList" :key="apiKey.Id" class="flex items-center gap-4 justify-between border rounded p-2 max-w-lg">
					<div class="min-w-0">
						<div class="font-medium wrap-anywhere">{{ apiKey.Name }}</div>
						<div class="text-xs text-muted">{{ apiKey.Permission === 'edit' ? 'Full Access' : 'Read Only' }} · Created {{ new Date(apiKey.CreatedAt).toLocaleDateString() }}</div>
					</div>
					<ConfirmationPopup title="Delete API Key" :body="`Are you sure you want to delete '${apiKey.Name}'?`" @confirm="() => deleteKey(apiKey.Id)">
						<UButton color="error" size="sm" class="cursor-pointer shrink-0">Delete</UButton>
					</ConfirmationPopup>
				</div>
			</div>
		</div>
		<div class="m-4 space-y-4">
			<h2 class="text-3xl">Import Your Data</h2>
			<UButton to="/import-toggl" icon="i-lucide-upload">Import from Toggl</UButton>
			<h2 class="text-3xl">Export Your Data</h2>
			<div class="text-sm max-w-lg">
				Download everything in your account — every entry since you started, your buckets (deleted ones included), tags, goals, settings and dashboard layout. JSON is one file for programs and backups; CSV is a ZIP of spreadsheet-ready tables. If a download doesn’t start, wait 30 seconds and try again. The same exports are available through the
				<ULink href="/apidocumentation#export" class="underline">API</ULink>.
			</div>
			<!-- Plain links rather than fetches: the browser streams the file
			     straight to disk instead of holding a full-history export in
			     page memory first. An external link skips the app's base path, so
			     it is added here. -->
			<div class="flex gap-4 flex-wrap">
				<UButton :href="exportUrl('json')" download external icon="i-lucide-download" size="xl" color="neutral" variant="outline">
					Download JSON
				</UButton>
				<UButton :href="exportUrl('csv')" download external icon="i-lucide-download" size="xl" color="neutral" variant="outline">
					Download CSV
				</UButton>
			</div>
		</div>
		<div class="m-4 space-y-4">
			<h2 class="text-3xl">Delete Account</h2>
			<div class="text-sm max-w-lg">
				Permanently delete your account and all of its data — entries, buckets, goals, tags, reports, and API keys. This cannot be undone.
			</div>
			<div v-if="deleteError !== null" class="my-4" role="alert">
				<UAlert title="Delete Account Error" icon="i-lucide-triangle-alert" :description="deleteError ?? ''" color="error" variant="subtle" />
			</div>
			<form v-if="loginMethods.password" method="post" class="space-y-4" novalidate @submit.prevent="openPasswordDeleteConfirm">
				<UFormField label="Confirm your password" size="xl">
					<UInput v-model="deletePassword" type="password" autocomplete="current-password" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<UButton color="error" size="xl" class="cursor-pointer" type="submit" :disabled="!deletePassword" :loading="deleting">Delete Account</UButton>
			</form>
			<!-- A password-less account is confirmed by an emailed code, so
			     without an email provider there is nothing to offer here. -->
			<div v-else-if="!providers.Email" class="text-sm text-warning">
				Deleting an account that has no password is confirmed with an emailed code, and this server has no email provider configured. Ask its administrator to remove the account.
			</div>
			<form v-else method="post" class="space-y-4" novalidate @submit.prevent="openTokenDeleteConfirm">
				<div>
					<UButton type="button" color="secondary" class="cursor-pointer" :disabled="deletionEmailSent" @click="startAccountDeletion">Email Me a Confirmation Code</UButton>
				</div>
				<div v-if="deletionEmailSent" class="text-sm text-warning">
					A confirmation code has been sent to your email. Paste it below to delete your account.
				</div>
				<UFormField label="Confirmation code" size="xl">
					<UInput v-model="deleteToken" class="w-full sm:w-auto sm:min-w-80" />
				</UFormField>
				<UButton color="error" size="xl" class="cursor-pointer" type="submit" :disabled="!deleteToken" :loading="deleting">Delete Account</UButton>
			</form>
			<ConfirmationPopup v-model:open="deleteConfirmOpen" title="Delete Account" body="Are you sure you want to permanently delete your account and all of its data?" @confirm="deleteAccount" />
		</div>
	</div>
</template>

<script lang="ts" setup>
import type { FormError, FormSubmitEvent } from "@nuxt/ui";
import type { Timezone } from "~~/shared/types/service/Timezone";
import { emailError, sameEmail } from "~~/shared/utils/email";
import { VARCHAR_MAX_LENGTH } from "~~/shared/utils/inputValidation";
import { PASSWORD_MIN_LENGTH, passwordError } from "~~/shared/utils/password";
import { EMAIL_CHANGE_LIFETIME_TEXT } from "~~/shared/utils/emailChange";
import type { SettingsSaveView } from "~~/shared/types/view/SettingsSaveView";
import { canonicalTimezoneName } from "~~/shared/utils/timezoneNames";
import type { SettingsView } from "~~/shared/types/view/SettingsView";
import type { ApiKeyView } from "~~/shared/types/view/ApiKeyView";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import type { LoginMethodsView } from "~~/shared/types/view/LoginMethodsView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

const colorMode = useColorMode();
useHead({ title: "Settings" });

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

const { run, notifySuccess } = useApi();
const { refresh: refreshAccountTimezone } = useAccountTimezone();
const { refresh: refreshAccountSettings } = useAccountSettings();
const { chosen: chosenClock } = useClockFormat();

const emailVerified = ref(false);
const pendingEmail = ref<string | null>(null);
const pendingEmailExpiresAt = ref<number | null>(null);
const cancellingEmailChange = ref(false);
const pendingEmailExpiry = computed(() => pendingEmailExpiresAt.value == null
	? `in ${EMAIL_CHANGE_LIFETIME_TEXT}`
	: `at ${new Date(pendingEmailExpiresAt.value * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short", hourCycle: chosenClock.value })}`);
const emailVerificationSent = ref(false);
const sendingVerification = ref(false);
const emailVerificationError = ref<string | null>(null);
const saveError = ref<string | null>(null);
const originalEmail = ref("");
const originalSettings = shallowRef<SettingsView>();
const passwordResetSent = ref(false);
const passwordResetMessage = ref("");

const route = useRoute();

// app.baseURL always ends in a slash ("/" unless the app is served under a prefix).
const exportUrl = (format: "json" | "csv") => `${useRuntimeConfig().app.baseURL}api/export/${format}`;
const query = route.query;
const authError = ref<string | null>(resolveSettingsAuthError(query.autherror));

const timerReminderOptions = [{ label: "Off", value: 0 }, ...Array.from({ length: 24 }, (_, i) => ({ label: `${i + 1} hours`, value: i + 1 }))];

const formState = reactive<{
	username: string | undefined;
	email: string | undefined;
	timezoneId: number | undefined;
	entryOwnership: string | undefined;
	dayCompletionStyle: DayCompletionStyle;
	clockFormat: ClockFormat;
	currentPassword: string;
	forgottenTimerHours: number;
}>({
	username: undefined,
	email: undefined,
	timezoneId: undefined,
	entryOwnership: undefined,
	dayCompletionStyle: DEFAULT_DAY_COMPLETION_STYLE,
	clockFormat: DEFAULT_CLOCK_FORMAT,
	currentPassword: "",
	forgottenTimerHours: 4,
});

const emailChanged = computed(() => !sameEmail(formState.email ?? "", originalEmail.value));

// Undoing the email edit forgets the password typed for it, so a later edit
// in the same tab asks for it again rather than sending it along unseen.
watch(emailChanged, (changed) => {
	if (!changed) formState.currentPassword = "";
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

// Whether an account without a password can sign in again here: one of its
// linked providers is enabled on this server. Only then is "sign out and back
// in" safe advice for an email change.
const canSignBackIn = computed(() =>
	(loginMethods.google && providers.value.Google) || (loginMethods.apple && providers.value.Apple));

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
  if (state.username !== originalSettings.value?.Username) {
    const username = state.username ?? "";
    if (!username.trim() || [...username].length > VARCHAR_MAX_LENGTH || username.includes("\u0000")) {
      errors.push({ name: 'username', message: `Username must contain 1–${VARCHAR_MAX_LENGTH} characters` })
    }
  }
  if (emailChanged.value) {
    const err = emailError(state.email)
    if (err) errors.push({ name: 'email', message: err })
  }
  if (!state.timezoneId) errors.push({ name: 'timezone', message: 'Required' })
  if (!state.entryOwnership) errors.push({ name: 'entryOwnership', message: 'Required' })
  if (emailChanged.value && loginMethods.password && !state.currentPassword) {
    errors.push({ name: 'currentPassword', message: 'Required to change your email' })
  }
  return errors
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	const initial = originalSettings.value;
	if (!initial) return;
	const { username, email, timezoneId, entryOwnership, dayCompletionStyle, clockFormat, forgottenTimerHours, currentPassword } = event.data;
	const response = await run(
		() => $fetch<IActionResult<SettingsSaveView | null>>(`/api/user/settings`, {
			method: "POST",
			body: {
				partial: true,
				username: username !== initial.Username ? username : undefined,
				email: email !== initial.Email ? email : undefined,
				timeZoneId: timezoneId !== initial.TimezoneId ? timezoneId : undefined,
				entryFillType: entryOwnership !== initial.EntryFillType ? entryOwnership : undefined,
				dayCompletionStyle: dayCompletionStyle !== initial.DayCompletionStyle ? dayCompletionStyle : undefined,
				clockFormat: clockFormat !== initial.ClockFormat ? clockFormat : undefined,
				forgottenTimerHours: forgottenTimerHours !== initial.ForgottenTimerHours ? forgottenTimerHours : undefined,
				currentPassword: emailChanged.value ? currentPassword : undefined,
			},
		}),
		{ pending: submitting, errorTitle: "Couldn't save settings" }
	);

	if (!response) return;

	if (response.Success) {
		// Refresh both the cached timezone and the client session so the header
		// account menu shows a renamed username immediately without a hard reload (USE-10).
		await refreshSession();
		await refreshAccountTimezone();
		await refreshAccountSettings({ dedupe: "cancel" });
		const pending = response.ResponseObject?.PendingEmail;
		if (pending) {
			notifySuccess(
				"Confirm your new email",
				`We sent a link to ${pending}. Your email stays ${initial.Email} until you follow it within ${EMAIL_CHANGE_LIFETIME_TEXT}.`,
			);
		}
		await navigateTo("/dashboard");
	}
	else {
		saveError.value = response.Message;
	}
}

const timeZoneOptions = ref<Timezone[]>([{ Id: 0, Name: "Select a Timezone" }]);

const newKeyValue = ref("");
const newKeyName = ref("");
const newKeyPermission = ref<"read_only" | "edit">("read_only");
const apiKeyError = ref<string | null>(null);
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
	const zones = await $fetch<Timezone[]>(`/api/utilities/timezones`);
	const currentZone = zones.find((zone) => zone.Id === currentUserSettings.TimezoneId);
	const canonicalCurrent = currentZone && canonicalTimezoneName(currentZone.Name);
	const zoneNames = new Set(zones.map((zone) => zone.Name));
	timeZoneOptions.value = zones.filter((zone) => {
		if (zone.Id === currentUserSettings.TimezoneId) return true;
		const canonical = canonicalTimezoneName(zone.Name);
		return canonical !== canonicalCurrent && (canonical === zone.Name || !zoneNames.has(canonical));
	});
	const loginMethodsResponse = await $fetch<LoginMethodsView>(`/api/auth/methods`);

	loginMethods.google = loginMethodsResponse.Google;
	loginMethods.apple = loginMethodsResponse.Apple;
	loginMethods.password = loginMethodsResponse.Password;

	formState.username = currentUserSettings.Username;
	formState.email = currentUserSettings.Email;
	originalEmail.value = currentUserSettings.Email;
	originalSettings.value = currentUserSettings;

	formState.timezoneId = currentUserSettings.TimezoneId;
	formState.entryOwnership = currentUserSettings.EntryFillType;
	formState.dayCompletionStyle = currentUserSettings.DayCompletionStyle;
	formState.clockFormat = currentUserSettings.ClockFormat;
	formState.forgottenTimerHours = currentUserSettings.ForgottenTimerHours;

	emailVerified.value = currentUserSettings.EmailVerified;
	pendingEmail.value = currentUserSettings.PendingEmail;
	pendingEmailExpiresAt.value = currentUserSettings.PendingEmailExpiresAt;

	apiKeyList.value = await $fetch<ApiKeyView[]>(`/api/user/apikeys`);
}, { pending: loading, errorTitle: "Couldn't load settings" }));

async function createApiKey() {
	if (!newKeyName.value.trim()) return;
	await run(async () => {
		const response = await $fetch<IActionResult<NewApiKeyView | null>>(`/api/user/newApiKey`, {
			method: "POST",
			body: { name: newKeyName.value, permission: newKeyPermission.value },
		});

		if (!response.Success) {
			apiKeyError.value = response.Message || "Couldn't create API key.";
			return;
		}

		apiKeyError.value = null;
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

async function cancelEmailChange() {
	const response = await run(
		() => $fetch<IActionResult<null>>(`/api/user/cancelEmailChange`, {
			method: "POST",
		}),
		{ pending: cancellingEmailChange, errorTitle: "Couldn't cancel email change" }
	);

	if (response?.Success) {
		pendingEmail.value = null;
		pendingEmailExpiresAt.value = null;
		notifySuccess("Email change cancelled", `Your email stays ${originalEmail.value}.`);
	}
}

async function startEmailVerification() {
	const response = await run(
		() => $fetch<IActionResult<string | null>>(`/api/email/startVerification`, {
			method: "POST",
		}),
		{ pending: sendingVerification, errorTitle: "Couldn't send verification email" }
	);

	if (!response) return;

	if (response.Success) {
		emailVerificationSent.value = true;
		emailVerificationError.value = null;
	}
	else {
		emailVerificationError.value = response.ResponseObject || response.Message || "Something went wrong sending the email. Please try again.";
	}
}

const { clear, fetch: refreshSession } = useUserSession();

const deleting = ref(false);
const deleteConfirmOpen = ref(false);
const deletePassword = ref("");
const deleteToken = ref("");
const deletionEmailSent = ref(false);
const deleteError = ref<string | null>(null);

function openPasswordDeleteConfirm() {
	if (!deletePassword.value || deleting.value) return;
	deleteConfirmOpen.value = true;
}

function openTokenDeleteConfirm() {
	if (!deleteToken.value || deleting.value) return;
	deleteConfirmOpen.value = true;
}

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
		// The only thing a finished deletion can leave to say.
		await navigateTo(response.ResponseObject ? "/login?notice=apple_access_remains" : "/login");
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

const changePasswordState = reactive({ current: "", next: "", retype: "" });
const changePasswordError = ref<string | null>(null);
const passwordChanged = ref(false);
const changingPassword = ref(false);

async function changePassword() {
	passwordChanged.value = false;
	// The same rule the server applies, so a refusal shows before the round trip.
	const localError = !changePasswordState.current
		? "Current password is required"
		: passwordError(changePasswordState.next)
			?? (changePasswordState.next !== changePasswordState.retype ? "Passwords do not match" : null);
	if (localError !== null) {
		changePasswordError.value = localError;
		return;
	}

	const response = await run(
		() => $fetch<IActionResult<null>>(`/api/user/changePassword`, {
			method: "POST",
			body: {
				currentPassword: changePasswordState.current,
				newPassword: changePasswordState.next,
				retypePassword: changePasswordState.retype,
			},
		}),
		{ pending: changingPassword, errorTitle: "Couldn't change password" }
	);

	if (!response) return;

	if (response.Success) {
		changePasswordError.value = null;
		passwordChanged.value = true;
		changePasswordState.current = "";
		changePasswordState.next = "";
		changePasswordState.retype = "";
	}
	else {
		changePasswordError.value = response.Message;
	}
}

</script>

<style></style>
