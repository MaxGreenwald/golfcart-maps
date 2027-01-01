package com.matchimus.golfcartmaps.car

import android.util.Log
import androidx.car.app.CarContext
import androidx.car.app.model.Action
import androidx.car.app.model.ActionStrip
import androidx.car.app.model.Template
import androidx.car.app.navigation.model.NavigationTemplate

/**
 * Keeps Android Auto from ever showing its "app error" screen because a template could not be built.
 * MapWithContentTemplate needs Car API level 7. When the host is older, or building the preferred
 * template throws, the screen falls back to a plain NavigationTemplate (Car API level 2), which every
 * navigation app host can draw on the map surface.
 */
object GCMCarTemplates {
    const val MAP_WITH_CONTENT_MIN_API = 7
    private const val TAG = "GCMCarTemplates"

    fun hostSupportsMapWithContent(carContext: CarContext): Boolean {
        return try {
            carContext.carAppApiLevel >= MAP_WITH_CONTENT_MIN_API
        } catch (t: Throwable) {
            Log.w(TAG, "Could not read the host Car API level", t)
            true
        }
    }

    /** Returns [preferred], or [fallback] when the host is too old or [preferred] fails. Never throws. */
    fun safe(carContext: CarContext, needsMapWithContent: Boolean, preferred: () -> Template, fallback: () -> Template): Template {
        if (!needsMapWithContent || hostSupportsMapWithContent(carContext)) {
            try {
                return preferred()
            } catch (t: Throwable) {
                Log.e(TAG, "Preferred car template failed, using fallback", t)
            }
        }
        try {
            return fallback()
        } catch (t: Throwable) {
            Log.e(TAG, "Fallback car template failed, using plain navigation template", t)
        }
        return NavigationTemplate.Builder()
            .setActionStrip(
                ActionStrip.Builder().addAction(Action.Builder().setTitle("Golf Cart Maps").build()).build(),
            )
            .build()
    }

    fun navigationFallback(actions: ActionStrip): Template {
        return NavigationTemplate.Builder().setActionStrip(actions).build()
    }
}
