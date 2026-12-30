<template>
	<div v-if="!loading" class="@container/page max-w-[68rem]">
		<PageHeader title="Settings" />
		<div class="grid grid-cols-1 items-start gap-5 @min-[56rem]/page:grid-cols-[12rem_minmax(0,1fr)] @min-[56rem]/page:gap-8">
			<nav aria-label="Settings sections" class="grid grid-cols-2 gap-1 @min-[36rem]/page:grid-cols-4 @min-[56rem]/page:sticky @min-[56rem]/page:top-24 @min-[56rem]/page:grid-cols-1 short:static!">
				<a
					v-for="section in sections"
					:key="section.id"
					:href="'#' + section.id"
					class="flex items-center gap-2 rounded-xl px-2 py-2.5 text-sm font-semibold hover:bg-elevated hover:text-highlighted focus-visible:outline-2 focus-visible:outline-primary"
				>
					<UIcon :name="section.icon" aria-hidden="true" class="shrink-0 text-lg text-muted" />
					{{ section.label }}
				</a>
			</nav>
			<div class="@container min-w-0 space-y-5">
				<UForm method="post" :validate="validate" :state="formState" class="panel divide-y divide-default" @submit="onSubmit">
					<SettingsSection id="account" title="Account" description="Your name in the app, and the address used for sign-in and password resets.">
						<template #action><a v-if="changed.account" href="#save" :class="SAVE_LINK">Review and save <Icon name="i-lucide-arrow-down" aria-hidden="true" /></a></template>
						<div v-if="saveError !== null" class="my-4" role="alert">
							<UAlert title="Save Settings Error" icon="i-lucide-triangle-alert" :description="saveError ?? ''" color="error" variant="subtle" />
						</div>

						<div class="grid grid-cols-1 gap-4 @min-[36rem]:grid-cols-2">
							<UFormField label="Username" name="username" size="lg">
								<UInput v-model="formState.username" autocomplete="username" class="w-full" />
							</UFormField>
							<UFormField label="Email" name="email" size="lg">
								<UInput v-model="formState.email" type="email" autocomplete="email" class="w-full" />
								<div v-if="!emailVerified && !providers.Email" class="mt-2 text-sm text-warning">
									This server has no email provider configured, so your email can't be verified and password reset is unavailable.
								</div>
								<div v-else-if="!emailVerificationSent && !emailVerified" class="mt-2 text-sm text-error">
									Your email is not verified. Verify it so this address is confirmed as yours.
								</div>
								<div v-if="emailVerificationSent" class="rounded-lg bg-warning/8 p-3 text-sm text-warning">
									You have been sent a verification email. Please check your inbox and spam folder.
								</div>
								<div v-if="emailVerificationError !== null" class="mt-2" role="alert">
									<UAlert title="Verification Email Error" icon="i-lucide-triangle-alert" :description="emailVerificationError" color="error" variant="subtle" />
								</div>
								<div v-if="!emailVerificationSent && emailVerified" class="mt-2 text-sm text-primary">
									Email is verified.
								</div>
								<!-- An email change waits for the new address to confirm it (#319). -->
								<div v-if="pendingEmail" class="mt-2 flex flex-wrap items-center gap-3 text-sm wrap-anywhere text-warning">
									<span>
										Waiting for {{ pendingEmail }} to confirm the change. Until then your email stays {{ originalEmail }}.
										The link we sent expires {{ pendingEmailExpiry }}.
									</span>
									<UButton size="sm" color="neutral" variant="outline" class="cursor-pointer" :loading="cancellingEmailChange" @click="cancelEmailChange">
										Cancel email change
									</UButton>
								</div>
							</UFormField>
						</div>
						<!-- The email is where password resets go, so changing it asks for the
						     current password (an account without one signs in again instead). -->
						<UFormField
							v-if="emailChanged && loginMethods.password"
							label="Current Password"
							name="currentPassword"
							size="lg"
							help="Required to change your email address. The change waits until the new address confirms it."
						>
							<UInput v-model="formState.currentPassword" type="password" autocomplete="current-password" class="w-full" />
						</UFormField>
						<div v-else-if="emailChanged && canSignBackIn" class="rounded-lg bg-warning/8 p-3 text-sm text-warning">
							Changing your email requires a recent sign-in because your account has no password. If saving fails, sign out, sign in again and change it within 10 minutes.
						</div>
						<div v-else-if="emailChanged" role="alert" class="text-sm text-error">
							Your account has no password, and the service it signs in with isn't available on this server right now, so
							don't sign out to change the email: you may not be able to sign back in. If saving is refused, ask the
							server's administrator.
						</div>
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
					</SettingsSection>

					<SettingsSection id="tracking" title="Time tracking" description="Which clock your days follow, and how entries and timers behave around it.">
						<template #action><a v-if="changed.tracking" href="#save" :class="SAVE_LINK">Review and save <Icon name="i-lucide-arrow-down" aria-hidden="true" /></a></template>
						<div class="grid grid-cols-1 gap-4 @min-[36rem]:grid-cols-2">
							<UFormField label="Timezone" name="timezone" size="lg">
								<USelect v-model="formState.timezoneId" :ui="wrappingSelect" :items="timeZoneOptions" value-key="Id" label-key="Name" class="w-full" />
							</UFormField>
							<UFormField label="Clock" name="clockFormat" size="lg" help="How times of day are shown and typed on the website, in the browser extension and in the phone apps. In the phone apps, Automatic follows your device.">
								<USelect v-model="formState.clockFormat" :items="CLOCK_FORMAT_OPTIONS" value-key="value" label-key="label" class="w-full" />
							</UFormField>
							<UFormField label="Entry Day Ownership" name="entryOwnership" size="lg">
								<USelect v-model="formState.entryOwnership" :ui="wrappingSelect" :items="entryBelongingOptions" value-key="value" label-key="label" class="w-full" />
							</UFormField>
							<UFormField label="Forgotten timer reminder" name="forgottenTimerHours" size="lg" help="Remind after this many hours or at local midnight. Keep going snoozes until the next interval. Off disables both reminders.">
								<USelect v-model="formState.forgottenTimerHours" :items="timerReminderOptions" class="w-full" />
							</UFormField>
						</div>
					</SettingsSection>
					<SettingsSection id="reports" title="Reports">
						<div class="grid grid-cols-1 items-center gap-4 @min-[36rem]:grid-cols-2">
							<UFormField label="Day Completion on the Month Report" name="dayCompletionStyle" size="lg" help="How each day's goal completion is drawn on the calendar.">
								<USelect v-model="formState.dayCompletionStyle" :ui="wrappingSelect" :items="DAY_COMPLETION_STYLE_OPTIONS" value-key="value" label-key="label" class="w-full" />
							</UFormField>
							<DayStylePreview :variant="formState.dayCompletionStyle" />
						</div>
					</SettingsSection>
					<div id="save" class="flex flex-wrap items-center gap-3 p-4 @min-[36rem]:px-6">
						<p role="status" class="mr-auto text-sm text-muted">{{ hasChanges ? "You have unsaved changes." : "Account, time tracking and report settings save together." }}</p>
						<UButton :loading="submitting" size="lg" class="px-6" type="submit">Save</UButton>
					</div>
				</UForm>

				<SettingsSection id="theme" title="Theme" description="Applies to this browser, right away." class="panel">
					<ClientOnly>
						<fieldset class="grid grid-cols-3 gap-2 @min-[36rem]:gap-4">
							<legend class="sr-only">Theme</legend>
							<label
								v-for="theme in THEMES" :key="theme.value"
								class="flex flex-col items-center gap-2 rounded-xl border-2 border-default p-2 @min-[36rem]:p-4 cursor-pointer font-bold text-sm hover:bg-elevated has-checked:border-primary has-checked:bg-primary/5 has-checked:text-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
							>
								<input v-model="colorMode.preference" type="radio" name="theme" :value="theme.value" class="sr-only">
								<span class="relative flex w-full max-w-28 rounded-md border border-default overflow-hidden" aria-hidden="true">
									<span
										v-for="mode in ['light', 'dark']" v-show="theme.value === 'system' || theme.value === mode" :key="mode"
										class="flex-1 p-1.5 @min-[36rem]:p-2 space-y-1.5"
										:class="mode === 'dark' ? 'bg-pine-900' : 'bg-pine-50'"
									>
										<span class="block rounded-full h-1 w-2/3" :class="mode === 'dark' ? 'bg-primary-500' : 'bg-primary-700'" />
										<span class="flex gap-1">
											<span class="h-4 rounded border-2 flex-1 border-blue-500 bg-blue-500/10" />
											<span v-if="theme.value !== 'system'" class="h-4 rounded border-2 flex-1 border-pink-500 bg-pink-500/10" />
										</span>
									</span>
								</span>
								<span class="flex items-center gap-1">
									<span class="hidden @min-[24rem]:inline-flex text-base" aria-hidden="true"><Icon :name="theme.icon" /></span>
									{{ theme.label }}
								</span>
							</label>
						</fieldset>
						<template #fallback><div class="h-24" /></template>
					</ClientOnly>
				</SettingsSection>

				<SettingsSection id="signin" title="Authentication" description="Your password and the accounts you can sign in with." class="panel">
					<div v-if="authError !== null" class="my-4" role="alert">
						<UAlert title="Authentication Settings Error" icon="i-lucide-triangle-alert" :description="authError ?? ''" color="error" variant="subtle" />
					</div>
					<!-- Both the reset and the "add a password" flows are driven by an
					     emailed link, so neither is offered without an email provider. -->
					<div v-if="!providers.Email" class="rounded-lg bg-warning/8 p-3 text-sm text-warning">
						{{ loginMethods.password ? "Password reset" : "Adding password login" }} needs an email provider, which this server doesn't have configured.
					</div>
					<div v-else-if="loginMethods.password">
						<UButton class="cursor-pointer" size="lg" color="neutral" variant="outline" @click="startPasswordReset">Reset Password</UButton>
					</div>
					<div v-else>
						<UButton class="cursor-pointer" size="lg" color="neutral" variant="outline" @click="startPasswordReset">Add Password Login</UButton>
					</div>
					<div v-if="passwordResetSent" class="rounded-lg bg-warning/8 p-3 text-sm text-warning">
						{{ passwordResetMessage || "You have been sent a password reset email. Please check your inbox and spam folder." }}
					</div>
					<!-- Changing the password needs no email (#287): the current password
					     is the proof. It signs out every other browser. -->
					<form v-if="loginMethods.password" method="post" class="max-w-lg space-y-4" novalidate @submit.prevent="changePassword">
						<h3 class="text-lg font-bold">Change Password</h3>
						<UFormField label="Current Password" name="changeCurrentPassword" size="lg">
							<UInput v-model="changePasswordState.current" type="password" autocomplete="current-password" class="w-full" />
						</UFormField>
						<UFormField label="New Password" name="changeNewPassword" size="lg" :help="`At least ${PASSWORD_MIN_LENGTH} characters.`">
							<UInput v-model="changePasswordState.next" type="password" autocomplete="new-password" class="w-full" />
						</UFormField>
						<UFormField label="Retype New Password" name="changeRetypePassword" size="lg">
							<UInput v-model="changePasswordState.retype" type="password" autocomplete="new-password" class="w-full" />
						</UFormField>
						<div v-if="changePasswordError !== null" role="alert">
							<UAlert title="Change Password Error" icon="i-lucide-triangle-alert" :description="changePasswordError ?? ''" color="error" variant="subtle" />
						</div>
						<div v-if="passwordChanged" role="status" class="text-sm text-primary">
							Password changed. Every other browser has been signed out.
						</div>
						<UButton class="cursor-pointer" size="lg" type="submit" :loading="changingPassword">Change Password</UButton>
					</form>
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
				</SettingsSection>

				<SettingsSection id="api" title="API Access" description="Keys let your own scripts and tools read or change your data." class="panel">
					<template #action>
						<ULink href="/apidocumentation" class="text-sm font-semibold text-primary underline underline-offset-2">API Documentation</ULink>
					</template>
					<div v-if="newKeyValue" class="p-3 rounded-xl border border-warning/40 bg-warning/5 space-y-1">
						<div class="text-sm font-semibold text-warning">Copy your new API key — it will not be shown again:</div>
						<div class="font-mono text-sm break-all select-all">{{ newKeyValue }}</div>
					</div>

					<div class="space-y-2">
						<h3 class="text-lg font-bold">Create New Key</h3>
						<div v-if="apiKeyError !== null" role="alert">
							<UAlert title="API Key Error" icon="i-lucide-triangle-alert" :description="apiKeyError" color="error" variant="subtle" />
						</div>
						<div class="grid grid-cols-1 items-end gap-3 @min-[34rem]:grid-cols-[minmax(0,1fr)_11rem_auto]">
							<UFormField label="Name" size="lg">
								<UInput v-model="newKeyName" placeholder="e.g. Home Server" class="w-full" />
							</UFormField>
							<UFormField label="Permission" size="lg">
								<USelect v-model="newKeyPermission" :items="permissionOptions" value-key="value" label-key="label" class="w-full" />
							</UFormField>
							<UButton class="justify-self-start" size="lg" :disabled="!newKeyName.trim()" @click="createApiKey">Create</UButton>
						</div>
					</div>

					<div class="space-y-2">
						<h3 class="text-lg font-bold">Your Keys</h3>
						<div v-if="apiKeyList.length === 0" class="text-sm text-muted">No API keys yet.</div>
						<div v-for="apiKey in apiKeyList" :key="apiKey.Id" class="flex items-center gap-4 justify-between border border-default rounded-xl p-3">
							<div class="min-w-0">
								<div class="font-medium wrap-anywhere">{{ apiKey.Name }}</div>
								<div class="text-xs text-muted">{{ apiKey.Permission === 'edit' ? 'Full Access' : 'Read Only' }} · Created {{ new Date(apiKey.CreatedAt).toLocaleDateString() }}</div>
							</div>
							<ConfirmationPopup title="Delete API Key" :body="`Are you sure you want to delete '${apiKey.Name}'?`" @confirm="() => deleteKey(apiKey.Id)">
								<UButton color="error" variant="outline" size="sm" class="cursor-pointer shrink-0">Delete</UButton>
							</ConfirmationPopup>
						</div>
					</div>
				</SettingsSection>

				<SettingsSection id="assistants" title="AI Assistants" description="Let ChatGPT, Claude, Gemini or another assistant that supports MCP read your time and, if you allow it, track it for you." class="panel">
					<UFormField label="Server address" size="lg" help="Add this address to your assistant as a connector or MCP server. It opens TimeHex, where you choose what it can do.">
						<div class="flex gap-2">
							<UInput :model-value="mcpAddress" readonly class="w-full font-mono" />
							<UButton color="neutral" variant="outline" icon="i-lucide-copy" aria-label="Copy the server address" class="cursor-pointer" @click="copyMcpAddress" />
						</div>
					</UFormField>

					<div class="space-y-2">
						<h3 class="text-lg font-bold">Connected Apps</h3>
						<div v-if="connectedApps.length === 0" class="text-sm text-muted">No apps connected yet. An assistant that uses one of your API keys isn’t listed here.</div>
						<div v-for="connectedApp in connectedApps" :key="connectedApp.Id" class="flex items-center gap-4 justify-between border border-default rounded-xl p-3">
							<div class="min-w-0">
								<div class="font-medium wrap-anywhere">{{ connectedApp.Name }}</div>
								<div class="text-xs text-muted">{{ connectedApp.Permission === 'edit' ? 'Read and Change' : 'Read Only' }} · Connected {{ new Date(connectedApp.CreatedAt).toLocaleDateString() }} · Last used {{ new Date(connectedApp.LastUsedAt).toLocaleDateString() }}</div>
							</div>
							<ConfirmationPopup title="Disconnect App" confirm-label="Disconnect" :body="`Disconnect ${connectedApp.Name}? It loses access to your account right away.`" @confirm="() => disconnectApp(connectedApp.Id)">
								<UButton color="error" variant="outline" size="sm" class="cursor-pointer shrink-0">Disconnect</UButton>
							</ConfirmationPopup>
						</div>
					</div>
				</SettingsSection>

				<div id="data" class="panel divide-y divide-default scroll-mt-24 short:scroll-mt-2">
					<SettingsSection id="import" title="Import Your Data" description="Bring in your tracking history from a Toggl Track CSV.">
						<UButton to="/import-toggl" icon="i-lucide-upload" size="lg" color="neutral" variant="outline">Import from Toggl</UButton>
					</SettingsSection>
					<SettingsSection id="export" title="Export Your Data">
						<div class="max-w-prose text-sm leading-relaxed">
							Download everything in your account — every entry since you started, your buckets (deleted ones included), tags, goals, settings and dashboard layout. JSON is one file for programs and backups. CSV is a ZIP of spreadsheet-ready tables. If a download doesn’t start, wait 30 seconds and try again. The same exports are available through the
							<ULink href="/apidocumentation#export" class="underline">API</ULink>.
						</div>
						<!-- Plain links rather than fetches: the browser streams the file
						     straight to disk instead of holding a full-history export in
						     page memory first. An external link skips the app's base path, so
						     it is added here. -->
						<div class="flex gap-4 flex-wrap">
							<UButton :href="exportUrl('json')" download external icon="i-lucide-download" size="lg" color="neutral" variant="outline">
								Download JSON
							</UButton>
							<UButton :href="exportUrl('csv')" download external icon="i-lucide-download" size="lg" color="neutral" variant="outline">
								Download CSV
							</UButton>
						</div>
					</SettingsSection>
				</div>

				<BillingSettings />

				<SettingsSection id="delete" title="Delete Account" description="Permanently delete your account and all of its data — entries, buckets, goals, tags, reports, and API keys. This cannot be undone." class="panel border-error/40" danger>
					<div v-if="deleteError !== null" class="my-4" role="alert">
						<UAlert title="Delete Account Error" icon="i-lucide-triangle-alert" :description="deleteError ?? ''" color="error" variant="subtle" />
					</div>
					<form v-if="loginMethods.password" method="post" class="max-w-lg space-y-4" novalidate @submit.prevent="openPasswordDeleteConfirm">
						<UFormField label="Confirm your password" size="lg">
							<UInput v-model="deletePassword" type="password" autocomplete="current-password" class="w-full" />
						</UFormField>
						<UButton color="error" size="lg" class="cursor-pointer" type="submit" :disabled="!deletePassword" :loading="deleting">Delete Account</UButton>
					</form>
					<!-- A password-less account is confirmed by an emailed code, so
					     without an email provider there is nothing to offer here. -->
					<div v-else-if="!providers.Email" class="rounded-lg bg-warning/8 p-3 text-sm text-warning">
						Deleting an account that has no password is confirmed with an emailed code, and this server has no email provider configured. Ask its administrator to remove the account.
					</div>
					<form v-else method="post" class="max-w-lg space-y-4" novalidate @submit.prevent="openTokenDeleteConfirm">
						<div>
							<UButton type="button" color="secondary" class="cursor-pointer" :disabled="deletionEmailSent" @click="startAccountDeletion">Email Me a Confirmation Code</UButton>
						</div>
						<div v-if="deletionEmailSent" class="rounded-lg bg-warning/8 p-3 text-sm text-warning">
							A confirmation code has been sent to your email. Paste it below to delete your account.
						</div>
						<UFormField label="Confirmation code" size="lg">
							<UInput v-model="deleteToken" class="w-full" />
						</UFormField>
						<UButton color="error" size="lg" class="cursor-pointer" type="submit" :disabled="!deleteToken" :loading="deleting">Delete Account</UButton>
					</form>
					<ConfirmationPopup v-model:open="deleteConfirmOpen" title="Delete Account" confirm-label="Delete Account" body="Are you sure you want to permanently delete your account and all of its data?" @confirm="deleteAccount" />
				</SettingsSection>
			</div>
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
import type { ConnectedAppView } from "~~/shared/types/view/OAuthViews";
import type { LoginMethodsView } from "~~/shared/types/view/LoginMethodsView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

const colorMode = useColorMode();
useHead({ title: "Settings" });

const wrappingSelect = { value: "text-left whitespace-normal wrap-anywhere", itemLabel: "whitespace-normal wrap-anywhere" };

const THEMES = [
	{ value: "system", label: "System", icon: "i-lucide-monitor" },
	{ value: "light", label: "Light", icon: "i-lucide-sun" },
	{ value: "dark", label: "Dark", icon: "i-lucide-moon" },
];

const SECTIONS = [
	{ id: "account", label: "Account", icon: "i-lucide-circle-user-round" },
	{ id: "tracking", label: "Time tracking", icon: "i-lucide-timer" },
	{ id: "reports", label: "Reports", icon: "i-lucide-calendar-days" },
	{ id: "theme", label: "Theme", icon: "i-lucide-sun-moon" },
	{ id: "signin", label: "Authentication", icon: "i-lucide-key-round" },
	{ id: "api", label: "API Access", icon: "i-lucide-code-xml" },
	{ id: "assistants", label: "AI Assistants", icon: "i-lucide-bot" },
	{ id: "data", label: "Import and export", icon: "i-lucide-database" },
	{ id: "delete", label: "Delete Account", icon: "i-lucide-trash-2" },
];

// The subscription section (#133) appears only where billing is configured.
const { billing } = useBillingConfig();
const sections = computed(() => billing.value.Enabled
	? [...SECTIONS.slice(0, -1), { id: "subscription", label: "Subscription", icon: "i-lucide-credit-card" }, SECTIONS.at(-1)!]
	: SECTIONS);

const loading = ref(true);
const submitting = ref(false);

// Instance-wide capabilities: linking a provider and every email-driven flow
// on this page are hidden when the integration behind them is unconfigured.
const { providers } = useAuthProviders();

const { run, notifySuccess, notifyError } = useApi();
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

/** Whether Save has anything to send. */
const changed = computed(() => {
	const saved = originalSettings.value;
	return {
		account: saved != null && (formState.username !== saved.Username || formState.email !== saved.Email),
		tracking: saved != null && (
			formState.timezoneId !== saved.TimezoneId
			|| formState.clockFormat !== saved.ClockFormat
			|| formState.entryOwnership !== saved.EntryFillType
			|| formState.forgottenTimerHours !== saved.ForgottenTimerHours
		),
		reports: saved != null && formState.dayCompletionStyle !== saved.DayCompletionStyle,
	};
});
const hasChanges = computed(() => changed.value.account || changed.value.tracking || changed.value.reports);
const SAVE_LINK = "flex items-center gap-1 rounded-sm text-sm font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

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
const connectedApps = ref<ConnectedAppView[]>([]);
// Set in the browser, which knows the address this server was reached at.
const mcpAddress = ref("");

const entryBelongingOptions = [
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
	connectedApps.value = await $fetch<ConnectedAppView[]>(`/api/user/connectedapps`);
	mcpAddress.value = `${window.location.origin}${withAppBaseUrl("/mcp", useRuntimeConfig().app.baseURL)}`;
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

async function copyMcpAddress() {
	// Missing on an instance reached over plain http, where the field can still be selected.
	try {
		await navigator.clipboard.writeText(mcpAddress.value);
		notifySuccess("Address copied");
	} catch {
		notifyError("Select the address and copy it yourself.", "Couldn't copy the address");
	}
}

async function disconnectApp(id: number) {
	const response = await run(
		() => $fetch<IActionResult<null>>(`/api/user/disconnectapp`, {
			method: "POST",
			body: { id },
		}),
		{ errorTitle: "Couldn't disconnect the app" }
	);
	if (!response?.Success) return;

	connectedApps.value = connectedApps.value.filter((connectedApp) => connectedApp.Id !== id);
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
