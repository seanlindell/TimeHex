package net.timehex.app.ui.auth

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.timehex.app.api.ApiEnvironment
import net.timehex.app.api.ServerAddress
import net.timehex.app.api.ServerProbe
import net.timehex.app.auth.SessionStore
import net.timehex.app.ui.LocalAppScope
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.FooterText
import net.timehex.app.ui.components.FormBottomSpacer
import net.timehex.app.ui.components.FormSection
import net.timehex.app.ui.components.LabeledValue
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.theme.TimeHexTheme

private sealed interface ProbeStatus {
    data object Idle : ProbeStatus
    data object Checking : ProbeStatus
    data class Failed(val message: String) : ProbeStatus
}

/**
 * Points the app at a self-hosted server, after checking the address answers
 * as TimeHex. Switching while signed in asks first, since it signs out.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ServerPickerContent(session: SessionStore, isOnline: () -> Boolean, onDone: () -> Unit) {
    val scope = LocalAppScope.current
    val focus = LocalFocusManager.current
    var address by rememberSaveable { mutableStateOf("") }
    var status by remember { mutableStateOf<ProbeStatus>(ProbeStatus.Idle) }
    var pendingSwitch by remember { mutableStateOf<ApiEnvironment?>(null) }
    val isBusy = status == ProbeStatus.Checking
    // The check belongs to this screen: leaving it (Back, a rotation) cancels the
    // check, so a server answering later can't switch servers behind the user's back.
    // The switch itself runs in the app's scope, so it always finishes.
    val probeScope = rememberCoroutineScope()

    fun change(environment: ApiEnvironment) {
        pendingSwitch = null
        scope.launch {
            status = ProbeStatus.Checking
            session.changeServer(environment)
            status = ProbeStatus.Idle
            onDone()
        }
    }

    fun requestSwitch(environment: ApiEnvironment) {
        if (session.state == SessionStore.State.SignedIn || session.state is SessionStore.State.AwaitingEmailVerification) {
            pendingSwitch = environment
        } else {
            change(environment)
        }
    }

    fun attemptSwitch() {
        focus.clearFocus()
        val url = try {
            ServerAddress.normalize(address)
        } catch (invalid: ServerAddress.Invalid) {
            status = ProbeStatus.Failed(invalid.message)
            return
        }
        probeScope.launch {
            status = ProbeStatus.Checking
            val outcome = ServerProbe().check(url, isOnline)
            if (outcome !is ServerProbe.Outcome.Reachable) {
                status = ProbeStatus.Failed(outcome.message)
                return@launch
            }
            status = ProbeStatus.Idle
            requestSwitch(ApiEnvironment.Custom(url))
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Server") },
                navigationIcon = { IconButton(onClick = onDone, enabled = !isBusy) { Icon(Icons.Default.Close, contentDescription = "Done") } },
            )
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
            FormSection(title = "Current server") {
                LabeledValue("Connected to", session.environment.displayName)
                FooterText(session.environment.summary)
            }
            FormSection(
                title = "Self-hosted server",
                footer = {
                    FooterText(
                        "Enter the address of a TimeHex instance you run. " +
                            "HTTPS is required unless the server is on your local network. " +
                            "Switching servers signs you out of this one.",
                    )
                },
            ) {
                OutlinedTextField(
                    address,
                    { address = it },
                    label = { Text("Server address") },
                    placeholder = { Text("timehex.example.com") },
                    singleLine = true,
                    shape = MaterialTheme.shapes.small,
                    enabled = !isBusy,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false, imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(onGo = { attemptSwitch() }),
                    modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                )
                (status as? ProbeStatus.Failed)?.let { ErrorLine(it.message) }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = ::attemptSwitch, enabled = !isBusy && address.isNotBlank()) { Text("Use this server") }
                    if (isBusy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                }
            }
            if (session.environment.isCustom) {
                FormSection {
                    TextButton(onClick = { requestSwitch(ApiEnvironment.BuiltIn) }, enabled = !isBusy) {
                        Text("Use ${ApiEnvironment.BuiltIn.displayName}")
                    }
                }
            }
            FormBottomSpacer()
        }
    }

    pendingSwitch?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingSwitch = null },
            title = { Text("Switch servers?") },
            text = { Text("You're signed in to ${session.environment.displayName}. Moving to ${target.displayName} signs you out of it.") },
            confirmButton = { TextButton(onClick = { change(target) }) { Text("Switch and sign out", color = TimeHexTheme.colors.error) } },
            dismissButton = { TextButton(onClick = { pendingSwitch = null }) { Text("Cancel") } },
        )
    }
}

/** The picker as Settings opens it. */
class ServerPickerScreen(private val model: SignedInModel) : Screen() {
    override val isForm = true

    @Composable
    override fun Content(nav: Navigator) {
        ServerPickerContent(model.session, model.network::currentlyOnline) { nav.dismiss(this) }
    }
}
