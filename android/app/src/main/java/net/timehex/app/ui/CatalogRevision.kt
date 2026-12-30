package net.timehex.app.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue

/**
 * Bumped after any successful bucket, tag or goal change, so the Track, Goals
 * and History screens reload what they show from the catalog.
 */
class CatalogRevision {
    var value by mutableIntStateOf(0)
        private set

    fun bump() {
        value += 1
    }
}
