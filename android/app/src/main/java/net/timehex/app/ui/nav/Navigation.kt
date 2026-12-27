package net.timehex.app.ui.nav

import androidx.compose.foundation.layout.RowScope
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarScrollBehavior
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.style.TextOverflow
import java.util.concurrent.atomic.AtomicLong

enum class Tab(val label: String) { Track("Track"), Goals("Goals"), History("History"), Settings("Settings") }

/**
 * One destination on a tab's stack. A screen object owns its own state (a
 * form's draft lives on it), so pushing a picker and coming back keeps what
 * was typed.
 */
abstract class Screen {
    val key: String = "screen-${counter.incrementAndGet()}"

    /** Forms cover the tab bar, like an iOS sheet. */
    open val isForm: Boolean = false

    @Composable
    abstract fun Content(nav: Navigator)

    private companion object {
        val counter = AtomicLong()
    }
}

/** A back stack per tab, as iOS keeps a navigation stack per tab. */
class Navigator(roots: (Tab) -> Screen) {
    var tab by mutableStateOf(Tab.Track)
        private set

    private val stacks = Tab.entries.associateWith { mutableStateListOf(roots(it)) }

    fun stack(tab: Tab): List<Screen> = stacks.getValue(tab)

    val current: Screen get() = stacks.getValue(tab).last()

    val canPop: Boolean get() = stacks.getValue(tab).size > 1

    fun push(screen: Screen) {
        stacks.getValue(tab).add(screen)
    }

    /** Removes the top screen; false at a tab's root. */
    fun pop(): Boolean {
        val stack = stacks.getValue(tab)
        if (stack.size <= 1) return false
        stack.removeAt(stack.lastIndex)
        return true
    }

    /** Pops `screen` and anything above it, wherever it is; a no-op once it's gone. */
    fun dismiss(screen: Screen) {
        for (stack in stacks.values) {
            val index = stack.indexOfFirst { it.key == screen.key }
            if (index > 0) {
                while (stack.size > index) stack.removeAt(stack.lastIndex)
                return
            }
        }
    }

    /** Shows a tab as it was left, for a deep link: unlike `select`, never pops. */
    fun show(tab: Tab) {
        this.tab = tab
    }

    /** True when a form is open on the current tab, which hides the tab bar. */
    val isShowingForm: Boolean get() = stacks.getValue(tab).any { it.isForm }

    /** Re-selecting the current tab returns to its root, as on iOS. */
    fun select(tab: Tab) {
        if (this.tab == tab) {
            val stack = stacks.getValue(tab)
            while (stack.size > 1) stack.removeAt(stack.lastIndex)
        } else {
            this.tab = tab
        }
    }

    fun replaceTop(screen: Screen) {
        val stack = stacks.getValue(tab)
        stack[stack.lastIndex] = screen
    }
}

/** The top bar every screen uses: back (or close, for forms) when it can go back. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ScreenTopBar(
    title: String,
    nav: Navigator,
    screen: Screen? = null,
    scrollBehavior: TopAppBarScrollBehavior? = null,
    actions: @Composable RowScope.() -> Unit = {},
    onBack: (() -> Unit)? = null,
    backEnabled: Boolean = true,
) {
    TopAppBar(
        title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        navigationIcon = {
            if (nav.canPop) {
                IconButton(onClick = { onBack?.invoke() ?: screen?.let(nav::dismiss) ?: nav.pop() }, enabled = backEnabled) {
                    if (screen?.isForm == true) {
                        Icon(Icons.Default.Close, contentDescription = "Cancel")
                    } else {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            }
        },
        actions = actions,
        scrollBehavior = scrollBehavior,
    )
}
