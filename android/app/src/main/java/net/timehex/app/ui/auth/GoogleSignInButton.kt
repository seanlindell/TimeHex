package net.timehex.app.ui.auth

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import net.timehex.app.R
import net.timehex.app.ui.theme.TimeHexTheme

// Google's Android button is 14sp text on a 20sp line, a 20dp logo and a 10dp gap. All of them grow
// together, to the size of the buttons around it and with the text size.
private val textSize = 16.sp
private val logoSize = textSize * (20f / 14)
private val gap = textSize * (10f / 14)
private val label = TextStyle(
    fontFamily = FontFamily(Font(R.font.google_sans_medium, FontWeight.Medium)),
    fontWeight = FontWeight.Medium,
    fontSize = textSize,
    lineHeight = textSize * (20f / 14),
)

/**
 * "Continue with Google" as Google's branding guidelines draw it: its logo, its typeface and its
 * colours, which no theme changes. https://developers.google.com/identity/branding-guidelines
 */
@Composable
fun GoogleSignInButton(enabled: Boolean, onClick: () -> Unit) {
    val isDark = TimeHexTheme.colors.isDark
    val fill = Color(if (isDark) 0xFF131314 else 0xFFFFFFFF)
    val text = Color(if (isDark) 0xFFE3E3E3 else 0xFF1F1F1F)
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        shape = MaterialTheme.shapes.small,
        // The logo's colours are fixed, so a disabled button fades as a whole.
        colors = ButtonDefaults.outlinedButtonColors(fill, text, disabledContainerColor = fill, disabledContentColor = text),
        border = BorderStroke(1.dp, Color(if (isDark) 0xFF8E918F else 0xFF747775)),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).alpha(if (enabled) 1f else 0.45f),
    ) {
        with(LocalDensity.current) {
            Image(painterResource(R.drawable.google_logo), contentDescription = null, modifier = Modifier.size(logoSize.toDp()))
            Spacer(Modifier.width(gap.toDp()))
        }
        Text("Continue with Google", style = label)
    }
}
