package net.timehex.app.model

import java.time.Instant
import kotlin.math.floor

/**
 * The API's numeric timestamps. Seconds everywhere except `ApiKey.CreatedAt`
 * (milliseconds); getting the unit wrong is silent (a seconds value read as
 * milliseconds lands in 1970), so every conversion goes through here.
 */
object Epoch {
    fun instant(seconds: Double): Instant = Instant.ofEpochMilli(Math.round(seconds * 1000))

    fun instantFromMillis(milliseconds: Double): Instant = Instant.ofEpochMilli(milliseconds.toLong())

    /** Whole seconds since 1970, the form request bodies take. */
    fun seconds(instant: Instant): Long = floor(instant.toEpochMilli() / 1000.0).toLong()
}
