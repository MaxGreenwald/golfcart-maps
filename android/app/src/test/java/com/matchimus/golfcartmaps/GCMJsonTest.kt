package com.matchimus.golfcartmaps

import com.matchimus.golfcartmaps.bridge.GCMJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GCMJsonTest {
    @Test
    fun parsePlanReadsLineAndManeuvers() {
        val raw = """
            {"ok":true,"meters":1200,"miles":0.7,"minutes":6,
             "line":[[32.8,-117.2],[32.81,-117.21]],
             "maneuvers":[
               {"type":"depart","text":"Head out on Main","short":"Head out on Main","road":"Main","meters":400,"toMeters":0,"turn":0,"lat":32.8,"lon":-117.2},
               {"type":"left","text":"Left onto Oak","short":"Left onto Oak","road":"Oak","meters":800,"toMeters":400,"turn":-90,"lat":32.81,"lon":-117.21}
             ]}
        """.trimIndent()
        val plan = GCMJson.parsePlan(raw)
        assertNotNull(plan)
        assertTrue(plan!!.ok)
        assertEquals(2, plan.line.size)
        assertEquals(32.8, plan.line[0].lat, 0.0001)
        assertEquals(2, plan.maneuvers.size)
        assertEquals("left", plan.maneuvers[1].type)
        assertEquals("Oak", plan.maneuvers[1].road)
    }

    @Test
    fun parsePlanFailureKeepsReason() {
        val plan = GCMJson.parsePlan("""{"ok":false,"reason":"No legal route"}""")
        assertNotNull(plan)
        assertFalse(plan!!.ok)
        assertEquals("No legal route", plan.reason)
    }

    @Test
    fun parseNavFixReadsStepAndSpeech() {
        val fix = GCMJson.parseNavFix("""{"idx":1,"off":4,"along":200,"toNext":80,"remaining":500,"arrived":false,"bearing":90,"course":88,"reroute":null,"say":"Turn left onto Oak"}""")
        assertNotNull(fix)
        assertEquals(1, fix!!.idx)
        assertEquals(80, fix.toNext)
        assertEquals("Turn left onto Oak", fix.say)
        assertEquals(null, fix.rerouteReason)
    }

    @Test
    fun parseNavFixReadsReroute() {
        val fix = GCMJson.parseNavFix("""{"idx":0,"off":40,"along":10,"toNext":10,"remaining":10,"arrived":false,"reroute":{"reason":"off route 40 m","course":12.5},"say":"Rerouting"}""")
        assertEquals("off route 40 m", fix!!.rerouteReason)
        assertEquals(12.5, fix.rerouteCourse!!, 0.01)
    }

    @Test
    fun parseNavIntentReadsGeoAndGoogleNavigation() {
        val geo = GCMJson.parseNavIntent("geo:32.79,-117.25")
        assertEquals(32.79, geo!!.lat, 0.0001)
        val nav = GCMJson.parseNavIntent("google.navigation:q=32.8,-117.2")
        assertEquals(-117.2, nav!!.lon, 0.0001)
    }

    @Test
    fun parseNavTargetHandlesAllStandardGeoFormats() {
        val direct = GCMJson.parseNavTarget("geo:32.7157,-117.1611")
        assertNotNull(direct)
        assertEquals(32.7157, direct!!.lat!!, 0.0001)
        assertEquals(-117.1611, direct.lon!!, 0.0001)
        assertEquals(null, direct.query)

        val biasedQuery = GCMJson.parseNavTarget("geo:32.7157,-117.1611?q=Coronado")
        assertNotNull(biasedQuery)
        assertEquals(32.7157, biasedQuery!!.lat!!, 0.0001)
        assertEquals(-117.1611, biasedQuery.lon!!, 0.0001)
        assertEquals("Coronado", biasedQuery.query)

        val voiceQuery = GCMJson.parseNavTarget("geo:0,0?q=Starbucks")
        assertNotNull(voiceQuery)
        assertEquals(null, voiceQuery!!.lat)
        assertEquals(null, voiceQuery.lon)
        assertEquals("Starbucks", voiceQuery.query)

        val labeledCoords = GCMJson.parseNavTarget("geo:0,0?q=32.71,-117.16(Beach)")
        assertNotNull(labeledCoords)
        assertEquals(32.71, labeledCoords!!.lat!!, 0.0001)
        assertEquals(-117.16, labeledCoords.lon!!, 0.0001)
        assertEquals("Beach", labeledCoords.label)
        assertEquals(null, labeledCoords.query)

        val noBaseCoords = GCMJson.parseNavTarget("geo:?q=123+Main+St")
        assertNotNull(noBaseCoords)
        assertEquals("123 Main St", noBaseCoords!!.query)

        val googleNavText = GCMJson.parseNavTarget("google.navigation:q=Starbucks+Coronado")
        assertNotNull(googleNavText)
        assertEquals("Starbucks Coronado", googleNavText!!.query)
    }

    @Test
    fun parseNavTargetRejectsMalformedAndEmptyUrisSafely() {
        assertEquals(null, GCMJson.parseNavTarget(null))
        assertEquals(null, GCMJson.parseNavTarget(""))
        assertEquals(null, GCMJson.parseNavTarget("   "))
        assertEquals(null, GCMJson.parseNavTarget("geo:0,0"))
        assertEquals(null, GCMJson.parseNavTarget("geo:abc,def"))
        assertEquals(null, GCMJson.parseNavTarget("geo:999,999"))
        assertEquals(null, GCMJson.parseNavTarget("https://example.com"))
    }
}
