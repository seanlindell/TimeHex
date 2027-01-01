package net.timehex.app.ui.settings

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.Label
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.MarkEmailUnread
import androidx.compose.material.icons.filled.PrivacyTip
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.TrackChanges
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.timehex.app.BuildConfig
import net.timehex.app.api.LegalUrls
import net.timehex.app.model.ClockFormat
import net.timehex.app.model.Entry
import net.timehex.app.model.EntryFillType
import net.timehex.app.model.SettingsChange
import net.timehex.app.model.UserSettings
import net.timehex.app.tracking.ActionOutcome
import net.timehex.app.ui.LocalAppScope
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.auth.EmailVerificationContent
import net.timehex.app.ui.auth.ServerPickerScreen
import net.timehex.app.ui.auth.VerificationContext
import net.timehex.app.ui.auth.VerificationVisibility
import net.timehex.app.ui.components.ErrorDialog
import net.timehex.app.ui.components.FooterText
import net.timehex.app.ui.components.FormBottomSpacer
import net.timehex.app.ui.components.FormSection
import net.timehex.app.ui.components.LabeledValue
import net.timehex.app.ui.components.LegalLinkRow
import net.timehex.app.ui.components.RowDivider
import net.timehex.app.ui.manage.BucketManagementScreen
import net.timehex.app.ui.manage.GoalManagementScreen
import net.timehex.app.ui.manage.TagManagementScreen
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.nav.ScreenTopBar
import net.timehex.app.ui.theme.TimeHexTheme

/** The management screens, the timezone, the server and the account. */
class SettingsScreen(private val model: SignedInModel) : Screen() {
    /** The verification revision already reflected here; it outlives a sign-out. */
    private var seenVerificationRevision = model.session.emailVerificationRevision
    private var isSigningOut by mutableStateOf(false)

    /** Why the last change to a setting was not saved. */
    private var saveError by mutableStateOf<String?>(null)

    private fun save(change: SettingsChange) {
        model.launch { saveError = model.settings.save(change, model.client).failureMessage }
    }

    private fun saveTimeZone(name: String) {
        model.launch { saveError = model.timeZones.update(name, model.client).failureMessage }
    }

    private val ActionOutcome.failureMessage: String? get() = if (success) null else message

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    override fun Content(nav: Navigator) {
        val appScope = LocalAppScope.current
        val session = model.session
        val timeZones = model.timeZones
        // Every visit re-reads it, as iOS does: the address may have been verified in a browser meanwhile.
        LaunchedEffect(Unit) { model.settings.refresh(model.client) }
        LaunchedEffect(session.emailVerificationRevision) {
            // Also runs each time Settings comes back on screen, so only a revision not yet applied counts.
            val revision = session.emailVerificationRevision
            if (revision == seenVerificationRevision || model.isVerificationScreenVisible) return@LaunchedEffect
            seenVerificationRevision = revision
            if (model.settings.settings == null) model.settings.refresh(model.client) else model.settings.markEmailVerified()
        }

        Scaffold(topBar = { TopAppBar(title = { Text("Settings") }) }) { padding ->
            Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
                FormSection("Manage") {
                    IconRow(Icons.Default.GridView, "Buckets") { nav.push(BucketManagementScreen(model)) }
                    RowDivider()
                    IconRow(Icons.AutoMirrored.Filled.Label, "Tags") { nav.push(TagManagementScreen(model)) }
                    RowDivider()
                    IconRow(Icons.Default.TrackChanges, "Goals") { nav.push(GoalManagementScreen(model)) }
                }
                FormSection("Timezone") {
                    SettingRow("Account", timeZones.updatingTo ?: timeZones.accountTimeZoneName ?: "Not set", enabled = !timeZones.isUpdating) {
                        nav.push(TimezonePickerScreen(model, ::saveTimeZone))
                    }
                    RowDivider()
                    LabeledValue("This device", timeZones.deviceTimeZoneName)
                    if (timeZones.hasMismatch) {
                        RowDivider()
                        TextButton(onClick = { saveTimeZone(timeZones.deviceTimeZoneName) }, enabled = !timeZones.isUpdating) {
                            Text("Use this device's timezone")
                        }
                    }
                }
                model.settings.shown?.let { TimeTrackingSection(it, nav) }
                FormSection(
                    "Server",
                    footer = {
                        FooterText(
                            if (session.environment.isCustom) {
                                "${session.environment.summary} This account and everything on these tabs live there."
                            } else {
                                "${session.environment.summary} Tap to point the app at an instance you run."
                            },
                        )
                    },
                ) {
                    Row(
                        Modifier.fillMaxWidth().clickable(role = Role.Button) { nav.push(ServerPickerScreen(model)) },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) { LabeledValue("Server", session.environment.displayName) }
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.outline)
                    }
                }
                FormSection("Account") {
                    val settings = model.settings.shown
                    if (settings != null) {
                        SettingRow("Username", settings.username, enabled = model.settings.saving == null) {
                            nav.push(UsernameEditorScreen(model, settings.username))
                        }
                        RowDivider()
                        EmailStatus(settings, nav)
                    } else if (model.settings.lastReadFailed) {
                        IconRow(Icons.Default.Refresh, "Retry account status", chevron = false) {
                            model.launch { model.settings.refresh(model.client) }
                        }
                    } else {
                        CircularProgressIndicator(
                            Modifier.padding(12.dp).size(24.dp).semantics { contentDescription = "Loading account status" },
                            strokeWidth = 2.dp,
                        )
                    }
                    RowDivider()
                    // Outside the condition: deleting must stay reachable whatever the status request did.
                    IconRow(Icons.Default.Delete, "Delete account", tint = TimeHexTheme.colors.error, labelColor = TimeHexTheme.colors.error) {
                        nav.push(AccountDeletionScreen(model))
                    }
                }
                FormSection("Legal") {
                    LegalLinkRow(Icons.Default.PrivacyTip, "Privacy Policy", LegalUrls.PRIVACY_POLICY)
                    RowDivider()
                    LegalLinkRow(Icons.Default.Description, "Terms of Service", LegalUrls.TERMS_OF_SERVICE)
                }
                FormSection(footer = { FooterText("Signing out revokes this device's token on the server.") }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        TextButton(
                            onClick = {
                                isSigningOut = true
                                appScope.launch {
                                    session.signOut()
                                    isSigningOut = false
                                }
                            },
                            enabled = !isSigningOut,
                        ) { Text("Sign out", color = TimeHexTheme.colors.error) }
                        if (isSigningOut) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    }
                }
                Text(
                    "TimeHex ${BuildConfig.VERSION_NAME}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.outline,
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                )
                FormBottomSpacer()
            }
        }
        ErrorDialog("Couldn't save", saveError) { saveError = null }
    }

    /** A choice is saved as it is made; one the server didn't take goes back, and a dialog says why. */
    @Composable
    private fun TimeTrackingSection(settings: UserSettings, nav: Navigator) {
        val enabled = model.settings.saving == null
        // A server that sends no clock would ignore a change to it.
        val clock = settings.clockFormat
        FormSection("Time tracking", footer = { if (clock != null) FooterText("Automatic shows times of day the way this device does.") }) {
            if (clock != null) {
                SettingRow("Clock", clock.label, enabled) {
                    nav.push(ChoiceScreen("Clock", ClockFormat.entries, clock, { it.label }) { save(SettingsChange.Clock(it)) })
                }
                RowDivider()
            }
            val ownership = EntryFillType.known(settings.entryFillType)
            SettingRow("Entry Day Ownership", ownership?.label ?: "Not set", enabled) {
                nav.push(
                    ChoiceScreen("Entry Day Ownership", EntryFillType.entries, ownership, { it.label }) { save(SettingsChange.EntryOwnership(it)) },
                )
            }
        }
    }

    @Composable
    private fun EmailStatus(settings: UserSettings, nav: Navigator) {
        if (settings.emailVerified) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(Icons.Default.CheckCircle, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Text("Email verified", color = MaterialTheme.colorScheme.primary)
            }
        } else {
            IconRow(Icons.Default.MarkEmailUnread, "Verify email") { nav.push(EmailVerificationScreen(model, settings.email)) }
        }
    }

    @Composable
    private fun IconRow(
        icon: ImageVector,
        label: String,
        chevron: Boolean = true,
        tint: Color = MaterialTheme.colorScheme.primary,
        labelColor: Color = Color.Unspecified,
        onClick: () -> Unit,
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(role = Role.Button, onClick = onClick),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Icon(icon, contentDescription = null, tint = tint)
            Text(label, style = MaterialTheme.typography.bodyLarge, color = labelColor, modifier = Modifier.weight(1f))
            if (chevron) Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.outline)
        }
    }
}

/** Verification as Settings opens it: its own feedback, and the account row refreshed on the way out. */
class EmailVerificationScreen(
    private val model: SignedInModel,
    private val email: String,
) : Screen() {
    @Composable
    override fun Content(nav: Navigator) {
        VerificationVisibility { visible ->
            model.isVerificationScreenVisible = visible
            if (!visible) {
                model.session.clearVerificationFeedback()
                model.launch { model.settings.refresh(model.client) }
            }
        }
        Scaffold(topBar = { ScreenTopBar("Verify email", nav, this) }) { padding ->
            EmailVerificationContent(model.session, email, VerificationContext.Settings, Modifier.padding(padding))
        }
    }
}
