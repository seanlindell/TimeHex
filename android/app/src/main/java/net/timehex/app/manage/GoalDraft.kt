package net.timehex.app.manage

import net.timehex.app.api.GoalInput
import net.timehex.app.model.EditGoal
import net.timehex.app.model.GoalRange
import net.timehex.app.model.GoalTimeType
import net.timehex.app.ui.components.CodeRules

/** How a goal's daily window varies across the week. */
enum class GoalShape(val label: String) {
    AllDays("Same every day"),
    WeekdayWeekend("Weekdays vs weekends"),
    PerDay("Different each day"),
    ;

    val timeTypes: List<GoalTimeType>
        get() = when (this) {
            AllDays -> listOf(GoalTimeType.AllDays)
            WeekdayWeekend -> listOf(GoalTimeType.Weekdays, GoalTimeType.Weekends)
            PerDay -> GoalTimeType.namedDays
        }

    companion object {
        fun inferred(ranges: List<GoalRange>): GoalShape = when (ranges.firstOrNull()?.timeType) {
            null, GoalTimeType.AllDays -> AllDays
            GoalTimeType.Weekdays, GoalTimeType.Weekends -> WeekdayWeekend
            else -> PerDay
        }
    }
}

/** The goal form's state. Saving replaces the goal's ranges outright. */
data class GoalDraft(
    val name: String = "",
    val code: String = "",
    val colorHex: String,
    val weight: Double = 1.0,
    val favorite: Boolean = false,
    val buckets: List<Int> = emptyList(),
    val ranges: List<GoalRange> = listOf(GoalRange(minimum = 0, maximum = null, timeType = GoalTimeType.AllDays)),
    val originalCode: String? = null,
    /** The buckets the goal had when opened: a deleted one may stay, but can't be added (#318). */
    val originalBuckets: Set<Int> = emptySet(),
) {
    val shape: GoalShape get() = GoalShape.inferred(ranges)

    /**
     * Re-shapes the ranges, carrying bounds across: the same day first, then
     * its weekday/weekend group, then whatever the first range held.
     */
    fun apply(shape: GoalShape): GoalDraft {
        if (shape == this.shape) return this
        val byType = ranges.groupBy { it.timeType }.mapValues { it.value.first() }
        val byGroup = ranges.groupBy { it.timeType.group }.mapValues { it.value.first() }
        val template = ranges.firstOrNull()
        return copy(
            ranges = shape.timeTypes.map { type ->
                val source = byType[type] ?: byGroup[type.group] ?: template
                GoalRange(minimum = source?.minimum, maximum = source?.maximum, timeType = type)
            },
        )
    }

    fun updateRange(type: GoalTimeType, transform: (GoalRange) -> GoalRange) =
        copy(ranges = ranges.map { if (it.timeType == type) transform(it) else it })

    val trimmedName: String get() = name.trim()
    val trimmedCode: String get() = code.trim()

    val impossibleRanges: List<GoalRange>
        get() = ranges.filter { range ->
            val min = range.minimum
            val max = range.maximum
            min != null && max != null && min > max
        }

    val isValid: Boolean
        get() = CodeRules.isValidName(trimmedName) &&
            CodeRules.isValid(trimmedCode, originalCode) &&
            weight > 0 &&
            buckets.isNotEmpty() &&
            ranges.isNotEmpty() &&
            impossibleRanges.isEmpty()

    val input: GoalInput
        get() = GoalInput(trimmedName, trimmedCode, colorHex, weight, favorite, buckets, ranges)

    companion object {
        fun of(goal: EditGoal, ranges: List<GoalRange>) = GoalDraft(
            name = goal.name,
            code = goal.code,
            colorHex = goal.color,
            weight = goal.weight,
            favorite = goal.favorite,
            buckets = goal.buckets,
            ranges = ranges.ifEmpty { listOf(GoalRange(minimum = 0, maximum = null, timeType = GoalTimeType.AllDays)) },
            originalCode = goal.code,
            originalBuckets = goal.buckets.toSet(),
        )
    }
}
