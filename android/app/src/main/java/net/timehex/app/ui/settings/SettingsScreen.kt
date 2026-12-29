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
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.MarkEmailUnread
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
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import net.timehex.app.BuildConfig
import net.timehex.app.api.settings
import net.timehex.app.ui.LocalAppScope
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.auth.EmailVerificationContent
import net.timehex.app.ui.auth.VerificationContext
import net.timehex.app.ui.auth.VerificationVisibility
import net.timehex.app.ui.components.FooterText
import net.timehex.app.ui.components.FormBottomSpacer
import net.timehex.app.ui.components.FormSection
import net.timehex.app.ui.components.LabeledValue
import net.timehex.app.ui.components.RowDivider
import net.timehex.app.ui.auth.ServerPickerScreen
import net.timehex.app.ui.manage.BucketManagementScreen
import net.timehex.app.ui.manage.GoalManagementScreen
import net.timehex.app.ui.manage.TagManagementScreen
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.nav.ScreenTopBar
import net.timehex.app.ui.theme.TimeHexTheme

private sealed interface AccountStatus {
    data object Loading : AccountStatus
    data class Loaded(val email: String, val isVerified: Boolean) : AccountStatus
    data object Failed : AccountStatus
}

/** The management screens, the timezone, the server and the account. */
class SettingsScreen(private val model: SignedInModel) : Screen() {
    private var accountStatus by mutableStateOf<AccountStatus>(AccountStatus.Loading)

    /** The verification revision already reflected here; it outlives a sign-out. */
    private var seenVerificationRevision = model.session.emailVerificationRevision
    private var timezoneFailed by mutableStateOf(false)
    private var isSigningOut by mutableStateOf(false)

    /** Without the spinner, a failed re-read keeps what was already loaded. */
    suspend fun loadAccountStatus(showLoading: Boolean = true) {
        val previous = accountStatus
        if (showLoading) accountStatus = AccountStatus.Loading
        accountStatus = try {
            val settings = model.client.settings()
            AccountStatus.Loaded(settings.email, settings.emailVerified)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            if (!showLoading && previous is AccountStatus.Loaded) previous else AccountStatus.Failed
        }
    }

    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    override fun Content(nav: Navigator) {
        val appScope = LocalAppScope.current
        val session = model.session
        val timeZones = model.timeZones
        // Every visit re-reads it, as iOS does: the address may have been verified in a browser meanwhile.
        LaunchedEffect(Unit) { loadAccountStatus(showLoading = accountStatus !is AccountStatus.Loaded) }
        LaunchedEffect(session.emailVerificationRevision) {
            // Also runs each time Settings comes back on screen, so only a revision not yet applied counts.
            val revision = session.emailVerificationRevision
            if (revision == seenVerificationRevision || model.isVerificationScreenVisible) return@LaunchedEffect
            seenVerificationRevision = revision
            when (val status = accountStatus) {
                is AccountStatus.Loaded -> accountStatus = status.copy(isVerified = true)
                else -> loadAccountStatus()
            }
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
                    LabeledValue("Account", timeZones.accountTimeZoneName ?: "Not set")
                    RowDivider()
                    LabeledValue("This device", timeZones.deviceTimeZoneName)
                    if (timeZones.hasMismatch) {
                        RowDivider()
                        TextButton(
                            onClick = { appScope.launch { timezoneFailed = !timeZones.adoptDeviceTimeZone(model.client) } },
                            enabled = !timeZones.isUpdating,
                        ) { Text("Use this device's timezone") }
                        if (timezoneFailed) {
                            Text("Couldn’t update timezone. Please try again.", color = TimeHexTheme.colors.danger, modifier = Modifier.padding(bottom = 8.dp))
                        }
                    }
                }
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
                    when (val status = accountStatus) {
                        is AccountStatus.Loaded -> if (status.isVerified) {
                            Row(
                                Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Icon(Icons.Default.CheckCircle, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                Text("Email verified", color = MaterialTheme.colorScheme.primary)
                            }
                        } else {
                            IconRow(Icons.Default.MarkEmailUnread, "Verify email") { nav.push(EmailVerificationScreen(model, status.email, this@SettingsScreen)) }
                        }
                        AccountStatus.Loading -> CircularProgressIndicator(
                            Modifier.padding(12.dp).size(24.dp).semantics { contentDescription = "Loading account status" },
                            strokeWidth = 2.dp,
                        )
                        AccountStatus.Failed -> IconRow(Icons.Default.Refresh, "Retry account status", chevron = false) {
                            model.launch { loadAccountStatus() }
                        }
                    }
                    RowDivider()
                    // Outside the when: deleting must stay reachable whatever the status request did.
                    IconRow(Icons.Default.Delete, "Delete account", tint = TimeHexTheme.colors.danger, labelColor = TimeHexTheme.colors.danger) {
                        nav.push(AccountDeletionScreen(model))
                    }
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
                        ) { Text("Sign out", color = TimeHexTheme.colors.danger) }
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
    private val settings: SettingsScreen,
) : Screen() {
    @Composable
    override fun Content(nav: Navigator) {
        VerificationVisibility { visible ->
            model.isVerificationScreenVisible = visible
            if (!visible) {
                model.session.clearVerificationFeedback()
                model.launch { settings.loadAccountStatus(showLoading = false) }
            }
        }
        Scaffold(topBar = { ScreenTopBar("Verify email", nav, this) }) { padding ->
            EmailVerificationContent(model.session, email, VerificationContext.Settings, Modifier.padding(padding))
        }
    }
}
