package net.timehex.app.ui.settings

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import net.timehex.app.api.ApiError
import net.timehex.app.api.TransportFailure
import net.timehex.app.api.timezoneOptions
import net.timehex.app.model.SettingsChange
import net.timehex.app.model.TimezoneOption
import net.timehex.app.ui.SignedInModel
import net.timehex.app.ui.components.CodeRules
import net.timehex.app.ui.components.EmptyState
import net.timehex.app.ui.components.ErrorDialog
import net.timehex.app.ui.components.FormScaffold
import net.timehex.app.ui.components.FormSection
import net.timehex.app.ui.components.FooterText
import net.timehex.app.ui.nav.Navigator
import net.timehex.app.ui.nav.Screen
import net.timehex.app.ui.nav.ScreenTopBar

/** A setting that can be changed: its name over its value, since some values are a sentence. */
@Composable
internal fun SettingRow(label: String, value: String, enabled: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyLarge)
            Text(value, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.outline)
    }
}

/** Picks one of a few values and goes back to Settings, which saves it. */
class ChoiceScreen<T>(
    private val title: String,
    private val options: List<T>,
    private val selected: T?,
    private val label: (T) -> String,
    private val onSelect: (T) -> Unit,
) : Screen() {
    @Composable
    override fun Content(nav: Navigator) {
        Scaffold(topBar = { ScreenTopBar(title, nav, this) }) { padding ->
            Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(vertical = 8.dp).selectableGroup()) {
                options.forEach { option ->
                    OptionRow(label(option), option == selected) {
                        nav.dismiss(this@ChoiceScreen)
                        if (option != selected) onSelect(option)
                    }
                }
            }
        }
    }
}

@Composable
private fun OptionRow(label: String, isSelected: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .selectable(selected = isSelected, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        RadioButton(selected = isSelected, onClick = null)
        Text(label, style = MaterialTheme.typography.bodyLarge)
    }
}

/** Zones whose name holds what was typed. `new york` finds `America/New_York`. */
internal fun matchingZones(options: List<TimezoneOption>, query: String): List<TimezoneOption> {
    val wanted = query.replace('_', ' ').trim()
    return if (wanted.isEmpty()) options else options.filter { it.name.replace('_', ' ').contains(wanted, ignoreCase = true) }
}

/** Every timezone the server knows, searchable. Picking one goes back to Settings, which saves it. */
class TimezonePickerScreen(private val model: SignedInModel, private val onSelect: (String) -> Unit) : Screen() {
    private var options by mutableStateOf<List<TimezoneOption>>(emptyList())
    private var loadError by mutableStateOf<ApiError?>(null)
    private var query by mutableStateOf("")

    private suspend fun load() {
        if (options.isNotEmpty()) return
        loadError = null
        try {
            options = model.client.timezoneOptions()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            loadError = error as? ApiError ?: ApiError.Transport(TransportFailure.Unknown)
        }
    }

    @Composable
    override fun Content(nav: Navigator) {
        LaunchedEffect(Unit) { load() }
        val current = model.timeZones.accountTimeZoneName
        val matches = matchingZones(model.timeZones.selectable(options), query)
        val error = loadError
        Scaffold(topBar = { ScreenTopBar("Timezone", nav, this) }) { padding ->
            Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = { Text("Find a timezone") },
                    leadingIcon = { Icon(Icons.Default.Search, null) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, imeAction = ImeAction.Search),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                )
                when {
                    error != null -> EmptyState("Couldn't load timezones", error.userMessage) {
                        TextButton(onClick = { model.launch { load() } }) { Text("Retry") }
                    }
                    options.isEmpty() -> Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(Modifier.semantics { contentDescription = "Loading timezones" })
                    }
                    matches.isEmpty() -> EmptyState("No results", "No timezone matches \"${query.trim()}\".")
                    else -> LazyColumn(Modifier.fillMaxSize().selectableGroup(), contentPadding = PaddingValues(bottom = 16.dp)) {
                        items(matches, key = { it.id }) { zone ->
                            OptionRow(zone.name, zone.name == current) {
                                nav.dismiss(this@TimezonePickerScreen)
                                if (zone.name != current) onSelect(zone.name)
                            }
                        }
                    }
                }
            }
        }
    }
}

/** Renames the account. Stays open on a failed save, so what was typed isn't lost. */
class UsernameEditorScreen(private val model: SignedInModel, private val stored: String) : Screen() {
    override val isForm = true
    private var username by mutableStateOf(stored)
    private var isSaving by mutableStateOf(false)
    private var saveError by mutableStateOf<String?>(null)

    private val canSave: Boolean get() = !isSaving && CodeRules.isValidName(username) && username.trim() != stored

    private fun save(nav: Navigator) {
        if (!canSave) return
        isSaving = true
        model.launch {
            val outcome = model.settings.save(SettingsChange.Username(username.trim()), model.client)
            isSaving = false
            if (outcome.success) nav.dismiss(this@UsernameEditorScreen) else saveError = outcome.message
        }
    }

    @Composable
    override fun Content(nav: Navigator) {
        FormScaffold("Username", nav, this, "Save", confirmEnabled = canSave, onConfirm = { save(nav) }, isBusy = isSaving) {
            FormSection(footer = { if (CodeRules.nameTooLong(username)) FooterText("Use at most 255 characters.", isError = true) }) {
                OutlinedTextField(
                    username,
                    { username = it },
                    label = { Text("Username") },
                    singleLine = true,
                    enabled = !isSaving,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { save(nav) }),
                    modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                )
            }
        }
        ErrorDialog("Couldn't save", saveError) { saveError = null }
    }
}
