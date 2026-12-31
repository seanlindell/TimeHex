package net.timehex.app.ui.auth

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.SystemUpdate
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.timehex.app.api.VersionMismatch
import net.timehex.app.auth.SessionStore
import net.timehex.app.ui.LocalAppScope
import net.timehex.app.ui.components.BrandLockup
import net.timehex.app.ui.theme.TimeHexTheme

/**
 * Stands in for the whole app while it and the server don't fit: before
 * sign-in as well as after, because requests would fail one at a time, or
 * worse, succeed and mean something else.
 */
@Composable
fun VersionMismatchRoot(session: SessionStore, mismatch: VersionMismatch, isOnline: () -> Boolean) {
    val appScope = LocalAppScope.current
    val scope = rememberCoroutineScope()
    var isChecking by remember { mutableStateOf(false) }
    var isPickingServer by rememberSaveable { mutableStateOf(false) }

    BackHandler(enabled = isPickingServer) { isPickingServer = false }
    if (isPickingServer) {
        ServerPickerContent(session, isOnline) { isPickingServer = false }
        return
    }

    Scaffold { padding ->
        AuthColumn(Modifier.padding(padding)) {
            BrandLockup(Modifier.padding(top = 36.dp))
            AuthPanel {
                Column(
                    Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Icon(
                        Icons.Default.SystemUpdate,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(36.dp),
                    )
                    Text(
                        mismatch.title,
                        style = MaterialTheme.typography.titleMedium,
                        color = TimeHexTheme.colors.highlighted,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.semantics { heading() },
                    )
                    Text(
                        mismatch.message(session.environment.displayName),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                    )
                    PrimaryButton("Check again", busy = isChecking, enabled = true) {
                        scope.launch {
                            isChecking = true
                            session.checkServerVersion()
                            isChecking = false
                        }
                    }
                }
            }
            TextButton(onClick = { isPickingServer = true }) { Text("Change server", fontWeight = FontWeight.SemiBold) }
            if (session.state != SessionStore.State.SignedOut) {
                TextButton(onClick = { appScope.launch { session.signOut() } }) { Text("Sign out", color = TimeHexTheme.colors.error) }
            }
        }
    }
}
