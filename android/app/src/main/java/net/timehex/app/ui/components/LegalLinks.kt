package net.timehex.app.ui.components

import android.content.Context
import android.content.Intent
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import net.timehex.app.api.LegalUrls

/** Opens a hosted legal page in a Custom Tab, falling back to the default browser. */
fun openLegalUrl(context: Context, url: String) {
    val uri = url.toUri()
    val opened = runCatching {
        CustomTabsIntent.Builder().build().launchUrl(context, uri)
    }
    if (opened.isFailure) {
        runCatching {
            context.startActivity(Intent(Intent.ACTION_VIEW, uri))
        }
    }
}

/**
 * A Settings row linking to a hosted legal page.
 *
 * Uses [LinkAnnotation.Url] on the label (without `Role.Button`) so TalkBack
 * reads the row as a link while tapping anywhere on the row opens it.
 */
@Composable
fun LegalLinkRow(icon: ImageVector, label: String, url: String) {
    val context = LocalContext.current
    val linkText = remember(label, url) {
        buildAnnotatedString {
            withLink(
                LinkAnnotation.Url(
                    url = url,
                    linkInteractionListener = { openLegalUrl(context, url) },
                ),
            ) {
                append(label)
            }
        }
    }
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clickable { openLegalUrl(context, url) },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        Text(linkText, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        Icon(Icons.AutoMirrored.Filled.OpenInNew, contentDescription = null, tint = MaterialTheme.colorScheme.outline)
    }
}

/**
 * Compact Privacy Policy and Terms of Service links for the auth screens.
 *
 * Each link is its own [Text] with a [LinkAnnotation.Url] so TalkBack focuses
 * them separately and announces each as a link, with a 48dp+ vertical target.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LegalLinksFooter(modifier: Modifier = Modifier) {
    FlowRow(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.Center,
    ) {
        LegalInlineLink("Privacy Policy", LegalUrls.PRIVACY_POLICY)
        Text(
            "·",
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.outline,
            modifier = Modifier
                .align(Alignment.CenterVertically)
                .clearAndSetSemantics {},
        )
        LegalInlineLink("Terms of Service", LegalUrls.TERMS_OF_SERVICE)
    }
}

@Composable
private fun LegalInlineLink(label: String, url: String) {
    val context = LocalContext.current
    val color = MaterialTheme.colorScheme.primary
    val text = remember(label, url, color) {
        buildAnnotatedString {
            withLink(
                LinkAnnotation.Url(
                    url = url,
                    styles = TextLinkStyles(style = SpanStyle(color = color)),
                    linkInteractionListener = { openLegalUrl(context, url) },
                ),
            ) {
                append(label)
            }
        }
    }
    Text(
        text = text,
        style = MaterialTheme.typography.labelLarge,
        modifier = Modifier.padding(horizontal = 4.dp, vertical = 14.dp),
    )
}
