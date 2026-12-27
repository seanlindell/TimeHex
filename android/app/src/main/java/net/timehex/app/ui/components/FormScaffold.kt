package net.timehex.app.ui.components

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.nav.ScreenTopBar

/**
 * A scrolling form under a top bar whose action is the confirm button (Save, Add, Split).
 * While [isBusy], the form can't be closed, as iOS disables Cancel and dismissal while
 * a sheet submits: the save carries on either way, and its error or "may have been
 * added" warning is shown here.
 */
@Composable
fun FormScaffold(
    title: String,
    nav: Navigator,
    screen: Screen,
    confirmLabel: String?,
    confirmEnabled: Boolean,
    onConfirm: () -> Unit,
    isBusy: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    BackHandler(enabled = isBusy) {}
    Scaffold(
        topBar = {
            ScreenTopBar(title, nav, screen, backEnabled = !isBusy, actions = {
                if (isBusy) {
                    CircularProgressIndicator(Modifier.padding(end = 16.dp).size(24.dp), strokeWidth = 2.dp)
                } else if (confirmLabel != null) {
                    TextButton(onClick = onConfirm, enabled = confirmEnabled) { Text(confirmLabel) }
                }
            })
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
            content()
            FormBottomSpacer()
        }
    }
}
