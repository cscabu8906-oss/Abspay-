package com.example.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

private val LightColorScheme = lightColorScheme(
    primary = AbspayElectric,
    onPrimary = Color.White,
    primaryContainer = AbspaySurfaceVariant,
    onPrimaryContainer = AbspayRoyal,
    secondary = AbspayRoyal,
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFDCE8FF),
    onSecondaryContainer = AbspayNavy,
    tertiary = AbspayCyan,
    onTertiary = AbspayNavy,
    background = AbspayIce,
    onBackground = AbspayTextDark,
    surface = AbspaySurface,
    onSurface = AbspayTextDark,
    surfaceVariant = AbspaySurfaceVariant,
    onSurfaceVariant = AbspayTextMuted,
    outline = AbspayOutline,
    error = AbspayError,
    onError = Color.White
)

private val DarkColorScheme = darkColorScheme(
    primary = Color(0xFF5490FF),
    onPrimary = AbspayNavy,
    primaryContainer = AbspayDarkSurfaceVariant,
    onPrimaryContainer = Color(0xFFDCE8FF),
    secondary = AbspayCyan,
    onSecondary = AbspayNavy,
    background = AbspayDarkBg,
    onBackground = Color(0xFFF1F5F9),
    surface = AbspayDarkSurface,
    onSurface = Color(0xFFF1F5F9),
    surfaceVariant = AbspayDarkSurfaceVariant,
    onSurfaceVariant = Color(0xFF94A3B8),
    outline = Color(0xFF233A7A),
    error = Color(0xFFF87171),
    onError = AbspayNavy
)

val AbspayShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(22.dp)
)

@Composable
fun AbspayTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme
    MaterialTheme(
        colorScheme = colorScheme,
        typography = AbspayTypography,
        shapes = AbspayShapes,
        content = content
    )
}
