package com.matchimus.golfcartmaps.car

import androidx.car.app.model.CarColor
import androidx.car.app.model.CarIcon
import androidx.car.app.navigation.model.Maneuver
import androidx.car.app.navigation.model.Step
import androidx.core.graphics.drawable.IconCompat
import com.matchimus.golfcartmaps.R
import com.matchimus.golfcartmaps.bridge.GCMManeuver

object GCMStepMap {
    fun maneuverType(type: String): Int = when (type) {
        "left" -> Maneuver.TYPE_TURN_NORMAL_LEFT
        "right" -> Maneuver.TYPE_TURN_NORMAL_RIGHT
        "slight_left" -> Maneuver.TYPE_TURN_SLIGHT_LEFT
        "slight_right" -> Maneuver.TYPE_TURN_SLIGHT_RIGHT
        "uturn" -> Maneuver.TYPE_U_TURN_LEFT
        "arrive" -> Maneuver.TYPE_DESTINATION
        "depart" -> Maneuver.TYPE_DEPART
        else -> Maneuver.TYPE_STRAIGHT
    }

    fun iconRes(type: String): Int = when (type) {
        "left", "slight_left" -> R.drawable.ic_maneuver_left
        "right", "slight_right" -> R.drawable.ic_maneuver_right
        "uturn" -> R.drawable.ic_maneuver_uturn
        "arrive" -> R.drawable.ic_maneuver_arrive
        else -> R.drawable.ic_maneuver_straight
    }

    fun step(m: GCMManeuver, icon: CarIcon): Step {
        val cue = m.short.ifBlank { m.text.ifBlank { m.road.ifBlank { "Continue" } } }
        val maneuver = Maneuver.Builder(maneuverType(m.type)).setIcon(icon).build()
        return Step.Builder(cue).setManeuver(maneuver).setRoad(m.road.ifBlank { cue }).build()
    }

    fun icon(context: android.content.Context, type: String): CarIcon {
        return CarIcon.Builder(IconCompat.createWithResource(context, iconRes(type))).setTint(CarColor.DEFAULT).build()
    }
}
