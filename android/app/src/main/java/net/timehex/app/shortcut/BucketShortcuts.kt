package net.timehex.app.shortcut

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import androidx.core.content.edit
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.createBitmap
import androidx.core.graphics.drawable.IconCompat
import net.timehex.app.format.HexColor
import net.timehex.app.sync.TrackingSnapshot

/**
 * A launcher shortcut per recently used bucket, "Start Reading" and so on: the
 * Android counterpart of Siri's "Start Reading in TimeHex". They run through
 * [ShortcutActionActivity], so the flow starts without the app opening.
 *
 * Published from the snapshot's quick-start buckets, the same ones the widget
 * offers, whenever the surfaces are redrawn. Launchers show four or five
 * shortcuts in all and two are the static ones (`res/xml/shortcuts.xml`), so
 * only the first [LIMIT] are published. The background poll redraws too, and
 * the system rate-limits shortcut updates from the background, so the list is
 * only republished when it changed.
 */
object BucketShortcuts {
    const val LIMIT = 3
    private const val PREFS = "timehex.shortcuts"
    private const val PUBLISHED = "published"
    private const val ID_PREFIX = "bucket-"

    /**
     * Signed out, they are removed: they would start flows on the account that
     * just left. A copy pinned to the home screen can't be removed, so each one
     * names its server and [ShortcutActionActivity] refuses it on another.
     */
    fun sync(context: Context, buckets: List<TrackingSnapshot.QuickStartBucket>, signedIn: Boolean, server: String) {
        val shown = if (signedIn) buckets.take(LIMIT) else emptyList()
        val key = server + "|" + shown.joinToString("|") { "${it.id}:${it.name}:${it.code}:${it.colorHex}" }
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getString(PUBLISHED, null) == key) return
        val published = if (shown.isEmpty()) {
            ShortcutManagerCompat.removeAllDynamicShortcuts(context)
            true
        } else {
            ShortcutManagerCompat.setDynamicShortcuts(context, shown.mapIndexed { rank, bucket -> shortcut(context, bucket, rank, server) })
        }
        // A refused update (rate limited) is retried on the next redraw.
        if (published) prefs.edit { putString(PUBLISHED, key) }
    }

    /** Tells the launcher a bucket's shortcut ran, so it can rank the shortcuts it shows. */
    fun reportUsed(context: Context, bucketId: Int) = ShortcutManagerCompat.reportShortcutUsed(context, "$ID_PREFIX$bucketId")

    private fun shortcut(context: Context, bucket: TrackingSnapshot.QuickStartBucket, rank: Int, server: String): ShortcutInfoCompat {
        val intent = Intent(context, ShortcutActionActivity::class.java)
            .setAction(ShortcutActionActivity.ACTION_START_FLOW)
            .putExtra(ShortcutActionActivity.EXTRA_BUCKET_ID, bucket.id)
            .putExtra(ShortcutActionActivity.EXTRA_BUCKET_NAME, bucket.name)
            .putExtra(ShortcutActionActivity.EXTRA_SERVER, server)
        return ShortcutInfoCompat.Builder(context, "$ID_PREFIX${bucket.id}")
            .setShortLabel(bucket.name)
            .setLongLabel("Start ${bucket.name}")
            .setIcon(IconCompat.createWithAdaptiveBitmap(icon(bucket)))
            .setIntent(intent)
            .setRank(rank)
            .build()
    }

    /**
     * The bucket's chip as an adaptive icon: its code in its colour on a pale
     * tint of it. Adaptive icons are 108 units with the middle 72 always shown,
     * so the code is sized to fit well inside that.
     */
    private fun icon(bucket: TrackingSnapshot.QuickStartBucket, sizePx: Int = 432): Bitmap {
        val color = HexColor.parse(bucket.colorHex) ?: DEFAULT_COLOR
        val bitmap = createBitmap(sizePx, sizePx)
        val canvas = Canvas(bitmap)
        canvas.drawColor(ColorUtils.blendARGB(WHITE, color, 0.18f))
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = ColorUtils.blendARGB(color, BLACK, 0.15f)
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            textAlign = Paint.Align.CENTER
            textSize = sizePx * 0.2f
        }
        val maxWidth = sizePx * 0.5f
        val width = paint.measureText(bucket.code)
        if (width > maxWidth) paint.textSize *= maxWidth / width
        val baseline = sizePx / 2f - (paint.descent() + paint.ascent()) / 2
        canvas.drawText(bucket.code, sizePx / 2f, baseline, paint)
        return bitmap
    }

    private const val WHITE = 0xFFFFFFFF.toInt()
    private const val BLACK = 0xFF000000.toInt()
    private const val DEFAULT_COLOR = 0xFF16A34A.toInt()
}
