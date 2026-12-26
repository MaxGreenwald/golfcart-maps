package com.matchimus.golfcartmaps

import androidx.car.app.navigation.model.Maneuver
import com.matchimus.golfcartmaps.car.GCMStepMap
import org.junit.Assert.assertEquals
import org.junit.Test

class GCMStepMapTest {
    @Test
    fun mapsCarPlayManeuverTypesToCarSteps() {
        assertEquals(Maneuver.TYPE_TURN_NORMAL_LEFT, GCMStepMap.maneuverType("left"))
        assertEquals(Maneuver.TYPE_TURN_NORMAL_RIGHT, GCMStepMap.maneuverType("right"))
        assertEquals(Maneuver.TYPE_TURN_SLIGHT_LEFT, GCMStepMap.maneuverType("slight_left"))
        assertEquals(Maneuver.TYPE_TURN_SLIGHT_RIGHT, GCMStepMap.maneuverType("slight_right"))
        assertEquals(Maneuver.TYPE_U_TURN_LEFT, GCMStepMap.maneuverType("uturn"))
        assertEquals(Maneuver.TYPE_DESTINATION, GCMStepMap.maneuverType("arrive"))
        assertEquals(Maneuver.TYPE_DEPART, GCMStepMap.maneuverType("depart"))
        assertEquals(Maneuver.TYPE_STRAIGHT, GCMStepMap.maneuverType("straight"))
    }
}
