package com.matchimus.golfcartmaps.car

import android.graphics.Color
import androidx.car.app.model.CarColor
import kotlin.math.pow

data class GCMMapTheme(
    val dark: Boolean,
    val background: Int,
    val text: Int,
    val textHalo: Int,
    val badgeBackground: Int,
    val legalRoad: Int,
    val avoidRoad: Int,
    val cautionRoad: Int,
    val routeLine: Int,
    val routeCasing: Int,
    val puckFill: Int,
    val puckStroke: Int,
)

/**
 * Day and night palettes for the Android Auto map surface and navigation templates.
 * Night mode uses a low-luminance background, high-contrast light text and controls,
 * and an invert + 180-degree hue-rotate color matrix so raster map tiles stay dark
 * while preserving natural blue water and green park hues.
 */
object GCMMapPalette {
    val DAY = GCMMapTheme(
        dark = false,
        background = 0xFFCDEEF3.toInt(),
        text = 0xFF0F172A.toInt(),
        textHalo = 0xFFFFFFFF.toInt(),
        badgeBackground = 0xE6FFFFFF.toInt(),
        legalRoad = 0xFF12A150.toInt(),
        avoidRoad = 0xFFE5484D.toInt(),
        cautionRoad = 0xFFD97706.toInt(),
        routeLine = 0xFF1D6FE0.toInt(),
        routeCasing = 0xFFFFFFFF.toInt(),
        puckFill = 0xFF1D6FE0.toInt(),
        puckStroke = 0xFFFFFFFF.toInt(),
    )

    val NIGHT = GCMMapTheme(
        dark = true,
        background = 0xFF12161C.toInt(),
        text = 0xFFF1F5F9.toInt(),
        textHalo = 0xFF0B0F14.toInt(),
        badgeBackground = 0xE618202A.toInt(),
        legalRoad = 0xFF22C55E.toInt(),
        avoidRoad = 0xFFF87171.toInt(),
        cautionRoad = 0xFFFBBF24.toInt(),
        routeLine = 0xFF60A5FA.toInt(),
        routeCasing = 0xFF0F172A.toInt(),
        puckFill = 0xFF60A5FA.toInt(),
        puckStroke = 0xFFF8FAFC.toInt(),
    )

    fun forMode(isDarkMode: Boolean): GCMMapTheme = if (isDarkMode) NIGHT else DAY

    /**
     * NavigationTemplate routing card background color that adapts to day and night mode.
     * Both values maintain high contrast with light foreground text.
     */
    fun navigationCardColor(): CarColor = CarColor.createCustom(0xFF0F6E43.toInt(), 0xFF121A24.toInt())

    /**
     * 4x5 ColorMatrix combining brightness inversion (c -> 230 - 0.88 * c) with a
     * 180-degree hue rotation so daytime OSM tiles render cleanly in night mode:
     * white/cream land becomes dark charcoal, dark road labels become light gray,
     * water stays dark navy blue, and parks stay dark green.
     */
    fun darkTileMatrix(): FloatArray {
        val s = -0.88f
        val offset = 230f
        // Hue-rotate 180deg matrix (H) multiplied by invert (I: c' = s*c + offset)
        // H rows sum to 1.0 so H * [offset, offset, offset] = [offset, offset, offset].
        // Actually since H * (s*c + offset) = (H*s)*c + offset:
        return floatArrayOf(
            -0.574f * s,  1.430f * s,  0.144f * s, 0f, offset,
             0.426f * s,  0.430f * s,  0.144f * s, 0f, offset,
             0.426f * s,  1.430f * s, -0.856f * s, 0f, offset,
             0f,          0f,          0f,         1f, 0f,
        )
    }

    /** Applies a 4x5 ColorMatrix to an sRGB triple (0..255) for deterministic unit testing. */
    fun applyMatrix(matrix: FloatArray, r: Int, g: Int, b: Int): Triple<Int, Int, Int> {
        fun ch(row: Int): Int {
            val base = row * 5
            val v = matrix[base] * r + matrix[base + 1] * g + matrix[base + 2] * b + matrix[base + 4]
            return v.toInt().coerceIn(0, 255)
        }
        return Triple(ch(0), ch(1), ch(2))
    }

    /** WCAG 2.1 relative luminance in [0.0, 1.0] for an ARGB color int. */
    fun relativeLuminance(argb: Int): Double {
        fun lin(c: Int): Double {
            val v = c / 255.0
            return if (v <= 0.03928) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
        }
        val r = (argb ushr 16) and 0xFF
        val g = (argb ushr 8) and 0xFF
        val b = argb and 0xFF
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    }
}
