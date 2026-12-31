package net.timehex.app.ui.auth

import androidx.activity.compose.BackHandler
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material.icons.filled.MarkEmailUnread
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import kotlinx.coroutines.launch
import net.timehex.app.api.completeEmailVerification
import net.timehex.app.api.signUp
import net.timehex.app.auth.SessionStore
import net.timehex.app.ui.LocalAppScope
import net.timehex.app.ui.components.BrandLockup
import net.timehex.app.ui.components.LegalLinksFooter
import net.timehex.app.ui.components.Panel
import net.timehex.app.ui.theme.TimeHexTheme

/** The signed-out flow: sign in, with sign-up and the server picker over it. */
@Composable
fun SignedOutRoot(session: SessionStore, isOnline: () -> Boolean) {
    var route by rememberSaveable { mutableStateOf("signIn") }
    BackHandler(enabled = route != "signIn") { route = "signIn" }
    when (route) {
        "signup" -> SignupContent(session) { route = "signIn" }
        "server" -> ServerPickerContent(session, isOnline) { route = "signIn" }
        else -> SignInContent(
            session,
            onSignup = {
                session.resetSignup()
                route = "signup"
            },
            onServer = {
                session.resetSignup()
                route = "server"
            },
        )
    }
}

/** A centred column, at most 420dp wide, that scrolls above the keyboard. */
@Composable
internal fun AuthColumn(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Box(modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()), contentAlignment = Alignment.TopCenter) {
        Column(
            Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(18.dp),
            content = content,
        )
    }
}

@Composable
internal fun AuthPanel(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Panel(
        modifier = modifier.border(1.dp, TimeHexTheme.colors.border, MaterialTheme.shapes.medium),
        contentPadding = PaddingValues(20.dp),
    ) {
        Column(
            Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            content = content,
        )
    }
}

@Composable
internal fun Notice(text: String) {
    Row(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
        Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
    }
}

@Composable
internal fun ErrorLine(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = TimeHexTheme.colors.error,
        modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
    )
}

@Composable
internal fun PrimaryButton(label: String, busy: Boolean, enabled: Boolean, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        enabled = enabled && !busy,
        shape = MaterialTheme.shapes.small,
        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
    ) {
        if (busy) {
            CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
        } else {
            Text(label, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun SignInContent(session: SessionStore, onSignup: () -> Unit, onServer: () -> Unit) {
    val scope = LocalAppScope.current
    val focus = LocalFocusManager.current
    val context = LocalContext.current
    val google by produceState(false, session.client) { value = session.googleAvailable() }
    var email by rememberSaveable { mutableStateOf("") }
    val password = rememberTextFieldState()
    val submit = {
        focus.clearFocus()
        scope.launch { session.signIn(email, password.text.toString()) }
        Unit
    }
    LaunchedEffect(session.environment) {
        if (session.signupAvailability == SessionStore.SignupAvailability.Checking ||
            session.signupAvailability == SessionStore.SignupAvailability.Unavailable
        ) {
            session.loadSignupAvailability()
        }
    }
    Scaffold { padding ->
        AuthColumn(Modifier.padding(padding)) {
            BrandLockup(Modifier.padding(top = 36.dp, bottom = 4.dp))
            AuthPanel {
                Text(
                    "Sign in",
                    style = MaterialTheme.typography.titleMedium,
                    color = TimeHexTheme.colors.highlighted,
                    modifier = Modifier.semantics { heading() },
                )
                OutlinedTextField(
                    email,
                    { email = it },
                    label = { Text("Email") },
                    singleLine = true,
                    shape = MaterialTheme.shapes.small,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Email,
                        capitalization = KeyboardCapitalization.None,
                        autoCorrectEnabled = false,
                        imeAction = ImeAction.Next,
                    ),
                    modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.Username + ContentType.EmailAddress },
                )
                OutlinedSecureTextField(
                    password,
                    label = { Text("Password") },
                    shape = MaterialTheme.shapes.small,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
                    onKeyboardAction = { submit() },
                    modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.Password },
                )
                session.verificationNotice?.let { Notice(it) }
                session.verificationError?.let { ErrorLine(it) }
                session.signInError?.let { ErrorLine(it) }
                PrimaryButton("Sign in", session.isSigningIn, enabled = true, onClick = submit)
                if (google) {
                    OutlinedButton(
                        onClick = {
                            focus.clearFocus()
                            session.startBrowserSignIn { CustomTabsIntent.Builder().build().launchUrl(context, it.toUri()) }
                        },
                        enabled = !session.isSigningIn,
                        shape = MaterialTheme.shapes.small,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                    ) { Text("Continue with Google") }
                }
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Don't have an account?", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                when (session.signupAvailability) {
                    SessionStore.SignupAvailability.Checking -> CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    SessionStore.SignupAvailability.Disabled -> Text(
                        "New account signup is currently closed.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.outline,
                        textAlign = TextAlign.Center,
                    )
                    else -> TextButton(onClick = onSignup) { Text("Create an account", fontWeight = FontWeight.SemiBold) }
                }
            }
            TextButton(onClick = onServer) {
                Icon(Icons.Default.Dns, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.outline)
                Text(
                    "Server: ${session.environment.displayName}",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.outline,
                    modifier = Modifier.padding(start = 6.dp),
                )
            }
            LegalLinksFooter()
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SignupContent(session: SessionStore, onCancel: () -> Unit) {
    val scope = LocalAppScope.current
    val focus = LocalFocusManager.current
    var username by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    val password = rememberTextFieldState()
    val confirmation = rememberTextFieldState()
    val isBusy = session.isSigningUp || session.isSigningIn
    val submit = {
        focus.clearFocus()
        scope.launch { session.signUp(username, email, password.text.toString(), confirmation.text.toString()) }
        Unit
    }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Sign up") },
                navigationIcon = { IconButton(onClick = onCancel, enabled = !isBusy) { Icon(Icons.Default.Close, contentDescription = "Cancel") } },
            )
        },
    ) { padding ->
        AuthColumn(Modifier.padding(padding)) {
            BrandLockup(Modifier.padding(top = 8.dp))
            AuthPanel {
                Text(
                    "Create your account",
                    style = MaterialTheme.typography.titleMedium,
                    color = TimeHexTheme.colors.highlighted,
                    modifier = Modifier.semantics { heading() },
                )
                OutlinedTextField(
                    username,
                    { username = it },
                    label = { Text("Name") },
                    singleLine = true,
                    shape = MaterialTheme.shapes.small,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                    modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.PersonFullName },
                )
                OutlinedTextField(
                    email,
                    { email = it },
                    label = { Text("Email") },
                    singleLine = true,
                    shape = MaterialTheme.shapes.small,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, autoCorrectEnabled = false, imeAction = ImeAction.Next),
                    modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.EmailAddress },
                )
                OutlinedSecureTextField(
                    password,
                    label = { Text("Password") },
                    shape = MaterialTheme.shapes.small,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Next),
                    modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.NewPassword },
                )
                OutlinedSecureTextField(
                    confirmation,
                    label = { Text("Confirm password") },
                    shape = MaterialTheme.shapes.small,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
                    onKeyboardAction = { submit() },
                    modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.NewPassword },
                )
                (session.signupError ?: session.signInError)?.let { ErrorLine(it) }
                PrimaryButton(
                    "Create account",
                    session.isSigningUp,
                    enabled = !isBusy && session.signupAvailability != SessionStore.SignupAvailability.Disabled,
                    onClick = submit,
                )
            }
            Text(
                "If this server sends email, you'll receive a link that returns here to verify your address.",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.outline,
                textAlign = TextAlign.Center,
            )
            LegalLinksFooter()
        }
    }
}

enum class VerificationContext { Signup, Settings }

/** Waiting for the emailed link, which can also be pasted. */
@Composable
fun EmailVerificationContent(session: SessionStore, email: String, context: VerificationContext, modifier: Modifier = Modifier) {
    val scope = LocalAppScope.current
    val focus = LocalFocusManager.current
    var input by rememberSaveable { mutableStateOf("") }
    val busy = session.isVerifyingEmail || session.isResendingVerification
    val verify = {
        focus.clearFocus()
        scope.launch { session.completeEmailVerification(input) }
        Unit
    }
    AuthColumn(modifier) {
        if (context == VerificationContext.Signup) {
            BrandLockup(Modifier.padding(top = 24.dp))
        }
        AuthPanel(Modifier.padding(top = if (context == VerificationContext.Signup) 0.dp else 4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Icon(
                    Icons.Default.MarkEmailUnread,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(28.dp),
                )
                Text(
                    "Verify your email",
                    style = MaterialTheme.typography.titleMedium,
                    color = TimeHexTheme.colors.highlighted,
                    modifier = Modifier.semantics { heading() },
                )
            }
            Text(
                verificationMessage(session, email, context),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            session.verificationNotice?.let { Notice(it) }
            session.verificationError?.let { ErrorLine(it) }
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Or paste the link from your email", style = MaterialTheme.typography.labelLarge)
                OutlinedTextField(
                    input,
                    { input = it },
                    label = { Text("Verification link or token") },
                    singleLine = true,
                    shape = MaterialTheme.shapes.small,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false, imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(onGo = { verify() }),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            PrimaryButton("Verify email", session.isVerifyingEmail, enabled = !busy, onClick = verify)
        }
        TextButton(onClick = { scope.launch { session.resendVerificationEmail() } }, enabled = !busy) {
            if (session.isResendingVerification) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else Text("Send another email")
        }
        if (context == VerificationContext.Signup) {
            TextButton(onClick = session::continueWithoutVerification, enabled = !busy) { Text("Continue for now", fontWeight = FontWeight.SemiBold) }
            TextButton(onClick = { scope.launch { session.signOut() } }, enabled = !busy) { Text("Sign out", color = TimeHexTheme.colors.error) }
        }
        Text(
            if (context == VerificationContext.Signup) {
                "You can use TimeHex before verification, but verifying now keeps account recovery available."
            } else {
                "Verifying your email keeps account recovery available."
            },
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.outline,
            textAlign = TextAlign.Center,
        )
    }
}

private fun verificationMessage(session: SessionStore, email: String, context: VerificationContext): AnnotatedString {
    val (before, after) = when {
        context == VerificationContext.Settings -> "Open the verification link sent to " to ", or paste it below."
        session.emailDelivery == SessionStore.EmailDelivery.Available ->
            "We sent a verification link to " to ". Open it on this device to return to TimeHex."
        session.emailDelivery == SessionStore.EmailDelivery.Unavailable ->
            "This server isn't set up to send email, so no verification link is coming to " to ". You can continue and use TimeHex."
        else -> "If this server sends email, a verification link is on its way to " to ". Open it on this device to return to TimeHex."
    }
    return buildAnnotatedString {
        append(before)
        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(email) }
        append(after)
    }
}

/** Signed in during signup and waiting on the emailed link. */
@Composable
fun AwaitingVerificationRoot(session: SessionStore, email: String) {
    Scaffold { padding -> EmailVerificationContent(session, email, VerificationContext.Signup, Modifier.padding(padding)) }
}

/** Keeps the shell's verification alert quiet while this screen reports for itself. */
@Composable
fun VerificationVisibility(onVisible: (Boolean) -> Unit) {
    DisposableEffect(Unit) {
        onVisible(true)
        onDispose { onVisible(false) }
    }
}
