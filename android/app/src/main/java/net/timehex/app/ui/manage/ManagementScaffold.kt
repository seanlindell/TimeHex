package net.timehex.app.ui.manage

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import net.timehex.app.manage.CatalogStore
import net.timehex.app.ui.components.ErrorDialog
import net.timehex.app.ui.components.FormBottomSpacer
import net.timehex.app.ui.components.StatusBanner
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.nav.ScreenTopBar

/**
 * A catalog list: status banner, pull to refresh, an Add action that turns
 * into a spinner while a change is in flight, and the store's failures as a
 * dialog.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManagementScaffold(
    title: String,
    nav: Navigator,
    screen: Screen,
    store: CatalogStore,
    addLabel: String,
    onAdd: () -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) {
    val scope = rememberCoroutineScope()
    var refreshing by remember { mutableStateOf(false) }
    Scaffold(
        topBar = {
            ScreenTopBar(title, nav, screen, actions = {
                if (store.isMutating) {
                    CircularProgressIndicator(Modifier.padding(end = 16.dp).size(24.dp), strokeWidth = 2.dp)
                } else {
                    IconButton(onClick = onAdd, enabled = store.canEdit) { Icon(Icons.Default.Add, contentDescription = addLabel) }
                }
            })
        },
    ) { padding ->
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = {
                scope.launch {
                    refreshing = true
                    store.load()
                    refreshing = false
                }
            },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
                StatusBanner(store.isOffline, store.hasLoaded, store.loadError) { scope.launch { store.load() } }
                content()
                FormBottomSpacer()
            }
        }
    }
    ErrorDialog("Couldn't do that", store.actionError) { store.actionError = null }
}
