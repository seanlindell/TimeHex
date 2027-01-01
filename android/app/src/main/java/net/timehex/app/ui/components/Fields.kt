package net.timehex.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset
import net.timehex.app.format.DurationFormatter
import net.timehex.app.format.HexColor
import net.timehex.app.time.DayBoundary
import net.timehex.app.ui.LocalIs24HourClock
import net.timehex.app.ui.theme.TimeHexTheme
import net.timehex.app.ui.theme.bucketColor

/** The name/code/colour rules buckets, tags and goals share (`shared/utils/catalogValidation.ts`). */
object CodeRules {
    const val REQUIREMENT = "A code is 3 or 4 capital letters or digits. It stands for the name in lists and charts."

    /** A code saved before the rules existed stays editable as long as it isn't changed. */
    fun isValid(code: String, original: String? = null): Boolean {
        if (code == original) return true
        val trimmed = code.trim()
        return trimmed.length in 3..4 && trimmed.all { it in 'A'..'Z' || it in '0'..'9' }
    }

    fun nameTooLong(name: String): Boolean = name.trim().codePointCount(0, name.trim().length) > 255

    fun isValidName(name: String): Boolean = name.isNotBlank() && !nameTooLong(name)
}

/** A row that opens something: a label, a value, a chevron. */
@Composable
fun NavigationRow(label: String, onClick: () -> Unit, enabled: Boolean = true, value: @Composable () -> Unit = {}) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        Spacer(Modifier.weight(1f))
        value()
        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = MaterialTheme.colorScheme.outline)
    }
}

@Composable
fun LabeledValue(label: String, value: String) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Text(value, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
fun SwitchRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit, enabled: Boolean = true) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(enabled = enabled, role = Role.Switch) { onCheckedChange(!checked) },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = null, enabled = enabled)
    }
}

@Composable
fun RowDivider(modifier: Modifier = Modifier) = HorizontalDivider(modifier, color = TimeHexTheme.colors.border.copy(alpha = 0.7f))

/** Name, code and colour, with the requirement shown under them. */
@Composable
fun IdentityFields(
    namePrompt: String,
    originalCode: String?,
    name: String,
    onNameChange: (String) -> Unit,
    code: String,
    onCodeChange: (String) -> Unit,
    colorHex: String,
    onColorChange: (String) -> Unit,
) {
    FormSection(
        footer = {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (CodeRules.nameTooLong(name)) FooterText("Use at most 255 characters.", isError = true)
                FooterText(CodeRules.REQUIREMENT, isError = !CodeRules.isValid(code, originalCode))
            }
        },
    ) {
        OutlinedTextField(
            value = name,
            onValueChange = onNameChange,
            label = { Text(namePrompt) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.size(8.dp))
        OutlinedTextField(
            value = code,
            onValueChange = { onCodeChange(it.uppercase()) },
            label = { Text("Code") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, autoCorrectEnabled = false),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.size(8.dp))
        ColorField(colorHex, onColorChange)
    }
}

private val palette = listOf(
    "#ef4444", "#f97316", "#f59e0b", "#eab308", "#84cc16", "#22c55e", "#10b981", "#14b8a6",
    "#06b6d4", "#0ea5e9", "#3b82f6", "#6366f1", "#8b5cf6", "#a855f7", "#d946ef", "#ec4899",
)

/** A swatch palette, a hex field and Random: the Android stand-in for the iOS colour wheel. Random goes below where the hex would not fit. */
@Composable
fun ColorField(colorHex: String, onChange: (String) -> Unit) {
    var text by remember(colorHex) { mutableStateOf(colorHex) }
    val random = @Composable { OutlinedButton(onClick = { onChange(HexColor.random()) }) { Text("Random") } }
    BoxWithConstraints {
        val fits = maxWidth / LocalDensity.current.fontScale >= 270.dp
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(
                    Modifier.size(36.dp)
                        .background(bucketColor(colorHex), CircleShape)
                        .border(1.dp, TimeHexTheme.colors.muted.copy(alpha = 0.4f), CircleShape)
                        .semantics { contentDescription = "Color $colorHex" },
                )
                OutlinedTextField(
                    value = text,
                    onValueChange = {
                        text = it.trim()
                        if (HexColor.isWritable(text)) onChange(text.lowercase().let { v -> if (v.startsWith("#")) v else "#$v" })
                    },
                    label = { Text("Color") },
                    singleLine = true,
                    isError = !HexColor.isWritable(text),
                    keyboardOptions = KeyboardOptions(autoCorrectEnabled = false),
                    modifier = Modifier.weight(1f),
                )
                if (fits) random()
            }
            if (!fits) random()
            FlowRow(Modifier.selectableGroup()) {
                palette.forEach { swatch ->
                    val selected = swatch.equals(colorHex, ignoreCase = true)
                    Box(
                        Modifier.size(48.dp)
                            .clip(CircleShape)
                            .selectable(selected = selected, role = Role.RadioButton) { onChange(swatch) }
                            .semantics { contentDescription = "Color $swatch" }
                            .padding(7.dp)
                            .background(Color(HexColor.parse(swatch)!!), CircleShape)
                            .then(if (selected) Modifier.border(3.dp, TimeHexTheme.colors.highlighted, CircleShape) else Modifier),
                    )
                }
            }
        }
    }
}

/** An optional duration in seconds: off, or hours/minutes/seconds up to 168 hours. */
@Composable
fun DurationField(title: String, seconds: Long?, onChange: (Long?) -> Unit) {
    val limit = 168L * 3600
    Column(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            if (seconds != null) {
                Text(
                    DurationFormatter.string(seconds.toDouble(), alwaysShowHours = true),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(end = 12.dp),
                )
            }
            Switch(
                checked = seconds != null,
                onCheckedChange = { onChange(if (it) seconds ?: 0 else null) },
                modifier = Modifier.semantics { contentDescription = title },
            )
        }
        if (seconds != null) {
            if (seconds !in 0..limit) {
                TextButton(onClick = { onChange(seconds.coerceIn(0, limit)) }) {
                    Text("Use the nearest allowed duration (0–168 hours)")
                }
            }
            val value = seconds.coerceIn(0, limit)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(bottom = 8.dp)) {
                NumberField("Hours", value / 3600, 168, Modifier.weight(1f)) { onChange(compose(it, (value / 60) % 60, value % 60, limit)) }
                NumberField("Minutes", (value / 60) % 60, 59, Modifier.weight(1f)) { onChange(compose(value / 3600, it, value % 60, limit)) }
                NumberField("Seconds", value % 60, 59, Modifier.weight(1f)) { onChange(compose(value / 3600, (value / 60) % 60, it, limit)) }
            }
        }
    }
}

private fun compose(hours: Long, minutes: Long, seconds: Long, limit: Long) = minOf(limit, hours * 3600 + minutes * 60 + seconds)

@Composable
private fun NumberField(label: String, value: Long, max: Long, modifier: Modifier, onChange: (Long) -> Unit) {
    var text by remember(value) { mutableStateOf(value.toString()) }
    OutlinedTextField(
        value = text,
        onValueChange = { input ->
            text = input.filter(Char::isDigit).take(3)
            text.toLongOrNull()?.let { onChange(it.coerceIn(0, max)) } ?: if (text.isEmpty()) onChange(0) else Unit
        },
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        modifier = modifier,
    )
}

/**
 * A date and a time in the account's zone. Changing only the date keeps the
 * time of day (seconds included), so an untouched field still equals what was
 * loaded; changing the time sets seconds to zero, as the iOS picker does.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateTimeField(
    label: String,
    value: Instant,
    boundary: DayBoundary,
    onChange: (Instant) -> Unit,
    range: ClosedRange<Instant>? = null,
) {
    var pickingDate by rememberSaveable { mutableStateOf(false) }
    var pickingTime by rememberSaveable { mutableStateOf(false) }
    val zoned = boundary.zoned(value)
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        TextButton(onClick = { pickingDate = true }) { Text(dateFormatter(boundary).format(value)) }
        TextButton(onClick = { pickingTime = true }) { Text(clockFormatter(boundary).format(value)) }
    }
    fun clamp(instant: Instant) = range?.let { maxOf(it.start, minOf(it.endInclusive, instant)) } ?: instant
    if (pickingDate) {
        DatePickerDialogField(
            initial = zoned.toLocalDate(),
            minDate = range?.start?.let(boundary::localDate),
            maxDate = range?.endInclusive?.let(boundary::localDate),
            onDismiss = { pickingDate = false },
        ) { date ->
            pickingDate = false
            onChange(clamp(zoned.with(date).toInstant()))
        }
    }
    if (pickingTime) {
        val is24Hour = LocalIs24HourClock.current
        val picked = rememberTimePickerState(zoned.hour, zoned.minute, is24Hour)
        // The clock can change while this dialog is open. The state takes it only when it is
        // created and the dial doesn't watch it, so move the state over, keeping the time
        // picked so far, and build the dial again.
        val state = remember(picked, is24Hour) { picked.apply { is24hour = is24Hour } }
        AlertDialog(
            onDismissRequest = { pickingTime = false },
            title = { Text(label) },
            text = { key(is24Hour) { TimePicker(state) } },
            confirmButton = {
                TextButton(onClick = {
                    pickingTime = false
                    // `with` keeps the value's offset when the new time is in the autumn's repeated
                    // hour, as the date change above does, rather than taking the earlier one.
                    onChange(clamp(zoned.with(LocalTime.of(state.hour, state.minute)).toInstant()))
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { pickingTime = false }) { Text("Cancel") } },
        )
    }
}

/** A date alone, for goal overrides. */
@Composable
fun DateField(label: String, value: LocalDate, boundary: DayBoundary, onChange: (LocalDate) -> Unit) {
    var picking by rememberSaveable { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        TextButton(onClick = { picking = true }) {
            Text(dateFormatter(boundary).format(value.atStartOfDay(boundary.zone)))
        }
    }
    if (picking) {
        DatePickerDialogField(value, null, null, onDismiss = { picking = false }) {
            picking = false
            onChange(it)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DatePickerDialogField(
    initial: LocalDate,
    minDate: LocalDate?,
    maxDate: LocalDate?,
    onDismiss: () -> Unit,
    onPick: (LocalDate) -> Unit,
) {
    // The Material picker works in UTC midnights; the account zone is applied by the caller.
    fun millis(date: LocalDate) = date.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
    val state = rememberDatePickerState(
        initialSelectedDateMillis = millis(initial),
        selectableDates = object : SelectableDates {
            override fun isSelectableDate(utcTimeMillis: Long): Boolean {
                val date = Instant.ofEpochMilli(utcTimeMillis).atZone(ZoneOffset.UTC).toLocalDate()
                return (minDate == null || date >= minDate) && (maxDate == null || date <= maxDate)
            }
        },
    )
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = {
                state.selectedDateMillis?.let { onPick(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate()) } ?: onDismiss()
            }) { Text("OK") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    ) { DatePicker(state) }
}

/** Space so a form's last field clears the keyboard and gesture bar. */
@Composable
fun FormBottomSpacer() = Spacer(Modifier.size(32.dp).width(1.dp))

/** A destructive row that asks first, as the iOS forms' delete buttons do. */
@Composable
fun DeleteButton(title: String, confirmationTitle: String, message: String, enabled: Boolean = true, onConfirm: () -> Unit) {
    var confirming by remember { mutableStateOf(false) }
    TextButton(onClick = { confirming = true }, enabled = enabled, modifier = Modifier.fillMaxWidth()) {
        Icon(Icons.Default.Delete, contentDescription = null, tint = TimeHexTheme.colors.error)
        Text(title, color = TimeHexTheme.colors.error, modifier = Modifier.padding(start = 8.dp).weight(1f))
    }
    if (confirming) {
        ConfirmDialog(confirmationTitle, message, "Delete", onConfirm = onConfirm, onDismiss = { confirming = false })
    }
}

/** A row in a management list: chip, name, optional detail, trailing controls. */
@Composable
fun CatalogRow(
    chip: @Composable () -> Unit,
    name: String,
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier,
    detail: String? = null,
    enabled: Boolean = true,
    trailing: @Composable () -> Unit = {},
) {
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .then(if (onClick != null) Modifier.clickable(enabled = enabled, role = Role.Button, onClick = onClick) else Modifier)
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        chip()
        Column(Modifier.weight(1f)) {
            Text(name, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            detail?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        trailing()
    }
}
