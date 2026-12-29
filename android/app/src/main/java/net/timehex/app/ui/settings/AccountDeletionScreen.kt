package net.timehex.app.ui.settings

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.timehex.app.auth.AccountDeletionStore
import net.timehex.app.ui.LocalAppScope
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.ConfirmDialog
import net.timehex.app.ui.components.FooterText
import net.timehex.app.ui.components.FormBottomSpacer
import net.timehex.app.ui.components.FormSection
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.nav.ScreenTopBar
import net.timehex.app.ui.theme.TimeHexTheme

/**
 * Permanently deletes the account, from Settings. Google Play requires in-app
 * deletion when an app can create accounts.
 */
class AccountDeletionScreen(private val model: SignedInModel) : Screen() {
    private val store = AccountDeletionStore(model.session)

    @Composable
    override fun Content(nav: Navigator) {
        val appScope = LocalAppScope.current
        val focus = LocalFocusManager.current
        val password = rememberTextFieldState()
        var code by rememberSaveable { mutableStateOf("") }
        var isConfirming by rememberSaveable { mutableStateOf(false) }

        val currentInput = when (store.confirmation) {
            AccountDeletionStore.Confirmation.Password -> password.text.toString()
            AccountDeletionStore.Confirmation.EmailedCode -> code
            else -> ""
        }

        // Leaving mid-request would hide why it was refused.
        BackHandler(enabled = store.isDeleting) {}

        LaunchedEffect(Unit) {
            if (store.confirmation == AccountDeletionStore.Confirmation.Loading) {
                store.load()
            }
        }

        Scaffold(
            topBar = {
                ScreenTopBar(
                    title = "Delete account",
                    nav = nav,
                    screen = this,
                    backEnabled = !store.isDeleting,
                )
            },
        ) { padding ->
            Column(
                Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .imePadding()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp),
            ) {
                FormSection {
                    Text(
                        "This permanently deletes your account on ${model.session.environment.displayName} and everything in it: " +
                            "entries, buckets, goals, tags, reports and API keys. You can't undo it.",
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(vertical = 8.dp),
                    )
                }

                when (val confirmation = store.confirmation) {
                    AccountDeletionStore.Confirmation.Loading -> {
                        Box(
                            Modifier.fillMaxWidth().padding(vertical = 24.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            CircularProgressIndicator(
                                Modifier.size(28.dp).semantics { contentDescription = "Loading your account" },
                                strokeWidth = 2.dp,
                            )
                        }
                    }

                    AccountDeletionStore.Confirmation.Password -> {
                        FormSection("Confirm your password") {
                            OutlinedSecureTextField(
                                password,
                                label = { Text("Password") },
                                enabled = !store.isDeleting,
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Password,
                                    imeAction = ImeAction.Done,
                                ),
                                onKeyboardAction = { focus.clearFocus() },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 8.dp)
                                    .semantics { contentType = ContentType.Password },
                            )
                        }
                        DeleteSection(
                            canDelete = store.proof(currentInput) != null && !store.isDeleting,
                            isDeleting = store.isDeleting,
                            error = store.error,
                            onRequestDelete = {
                                focus.clearFocus()
                                isConfirming = true
                            },
                        )
                    }

                    AccountDeletionStore.Confirmation.EmailedCode -> {
                        FormSection(
                            title = "Confirm by email",
                            footer = {
                                FooterText(
                                    if (store.hasSentCode) {
                                        "We sent a code to your account's email address. It works for one hour."
                                    } else {
                                        "Your account has no password, so we email you a code to confirm it's you."
                                    },
                                )
                            },
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                TextButton(
                                    onClick = { model.launch { store.sendCode() } },
                                    enabled = !store.isSendingCode && !store.isDeleting,
                                ) {
                                    Text(if (store.hasSentCode) "Email me another code" else "Email me a confirmation code")
                                }
                                if (store.isSendingCode) {
                                    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                                }
                            }
                            OutlinedTextField(
                                value = code,
                                onValueChange = { code = it },
                                label = { Text("Confirmation code") },
                                singleLine = true,
                                enabled = !store.isDeleting,
                                keyboardOptions = KeyboardOptions(
                                    capitalization = KeyboardCapitalization.None,
                                    autoCorrectEnabled = false,
                                    imeAction = ImeAction.Done,
                                ),
                                keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
                                modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                            )
                        }
                        DeleteSection(
                            canDelete = store.proof(currentInput) != null && !store.isDeleting,
                            isDeleting = store.isDeleting,
                            error = store.error,
                            onRequestDelete = {
                                focus.clearFocus()
                                isConfirming = true
                            },
                        )
                    }

                    AccountDeletionStore.Confirmation.Unavailable -> {
                        FormSection {
                            Text(
                                "Your account has no password, so deleting it is confirmed with an emailed code, and this " +
                                    "server isn't set up to send email. Ask its administrator to delete the account.",
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(vertical = 8.dp),
                            )
                        }
                    }

                    is AccountDeletionStore.Confirmation.Failed -> {
                        FormSection {
                            Text(
                                confirmation.message,
                                style = MaterialTheme.typography.bodyMedium,
                                color = TimeHexTheme.colors.danger,
                                modifier = Modifier
                                    .padding(top = 8.dp)
                                    .semantics { liveRegion = LiveRegionMode.Polite },
                            )
                            TextButton(onClick = { model.launch { store.load() } }) {
                                Text("Try again")
                            }
                        }
                    }
                }

                FormBottomSpacer()
            }
        }

        if (isConfirming) {
            ConfirmDialog(
                title = "Delete your account?",
                message = "Your account and all of its data will be permanently deleted.",
                confirmLabel = "Delete account",
                onConfirm = { appScope.launch { store.delete(currentInput) } },
                onDismiss = { isConfirming = false },
            )
        }
    }
}

@Composable
private fun DeleteSection(
    canDelete: Boolean,
    isDeleting: Boolean,
    error: String?,
    onRequestDelete: () -> Unit,
) {
    FormSection(
        footer = error?.let { message ->
            {
                Box(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                    FooterText(message, isError = true)
                }
            }
        },
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(
                onClick = onRequestDelete,
                enabled = canDelete,
                colors = ButtonDefaults.textButtonColors(contentColor = TimeHexTheme.colors.danger),
            ) {
                Text("Delete account")
            }
            if (isDeleting) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            }
        }
    }
}
