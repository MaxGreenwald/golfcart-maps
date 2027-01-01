package com.matchimus.golfcartmaps.car

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.location.Location
import android.os.Handler
import android.os.Looper
import androidx.car.app.AppManager
import androidx.car.app.Screen
import androidx.car.app.Session
import androidx.car.app.navigation.NavigationManager
import androidx.car.app.navigation.NavigationManagerCallback
import androidx.car.app.navigation.model.Destination
import androidx.car.app.navigation.model.TravelEstimate
import androidx.car.app.navigation.model.Trip
import androidx.car.app.model.DateTimeWithZone
import androidx.car.app.model.Distance
import androidx.core.content.ContextCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.matchimus.golfcartmaps.bridge.GCMBridge
import com.matchimus.golfcartmaps.bridge.GCMJson
import com.matchimus.golfcartmaps.bridge.GCMLatLon
import com.matchimus.golfcartmaps.bridge.GCMNavFix
import com.matchimus.golfcartmaps.bridge.GCMNavTarget
import com.matchimus.golfcartmaps.bridge.GCMPlace
import com.matchimus.golfcartmaps.bridge.GCMPlan
import com.matchimus.golfcartmaps.nav.GCMNavService
import org.json.JSONObject
import java.util.TimeZone
import java.util.concurrent.TimeUnit

class GCMCarSession : Session(), DefaultLifecycleObserver {
    val renderer = GCMMapRenderer()
    val main = Handler(Looper.getMainLooper())
    var voice: GCMVoice? = null
    var plan: GCMPlan? = null
    var dest: GCMPlace? = null
    var lastFix: GCMNavFix? = null
    var guiding = false
    var testDrive = false
    var lastLat = 32.84
    var lastLon = -117.27
    var lastCourse: Double? = null
    var lastSpeed: Double? = null
    private var locCallback: LocationCallback? = null
    private var testTick: Runnable? = null
    private var testIndex = 0

    init {
        lifecycle.addObserver(this)
    }

    override fun onCreate(owner: LifecycleOwner) {
        // Each startup step is isolated: a failure in voice, the map surface, the hidden WebView or
        // location must never take down the car session (Android Auto would show an error screen).
        safely("voice") { voice = GCMVoice(carContext) }
        safely("dark mode") { renderer.setDarkMode(carContext.isDarkMode) }
        safely("surface") { carContext.getCarService(AppManager::class.java).setSurfaceCallback(renderer) }
        safely("navigation callback") {
            carContext.getCarService(NavigationManager::class.java).setNavigationManagerCallback(object : NavigationManagerCallback {
                override fun onStopNavigation() {
                    endGuidance()
                }
                override fun onAutoDriveEnabled() {
                    startTestDrive()
                }
            })
        }
        safely("headless webview") { GCMBridge.ensureHeadless(carContext) }
        safely("track") { GCMBridge.track("session") }
        safely("status") {
            GCMBridge.call("status()") { raw ->
                safely("status result") {
                    val st = GCMJson.parseStatus(raw) ?: return@safely
                    st.center?.let {
                        lastLat = it.lat
                        lastLon = it.lon
                        renderer.setCenter(it.lat, it.lon, keepFollow = true)
                    }
                }
            }
        }
        // No location permission on a fresh install is normal: startLocation() returns without asking.
        safely("location") { startLocation() }
    }

    private inline fun safely(step: String, block: () -> Unit) {
        try {
            block()
        } catch (t: Throwable) {
            android.util.Log.e("GCMCarSession", "Android Auto startup step failed: $step", t)
        }
    }

    override fun onDestroy(owner: LifecycleOwner) {
        stopLocation()
        stopTestDrive()
        voice?.shutdown()
        try {
            carContext.getCarService(NavigationManager::class.java).navigationEnded()
        } catch (_: Exception) {
        }
    }

    override fun onCarConfigurationChanged(newConfiguration: Configuration) {
        super.onCarConfigurationChanged(newConfiguration)
        safely("dark mode") {
            val nightMask = newConfiguration.uiMode and Configuration.UI_MODE_NIGHT_MASK
            val dark = when (nightMask) {
                Configuration.UI_MODE_NIGHT_YES -> true
                Configuration.UI_MODE_NIGHT_NO -> false
                else -> try { carContext.isDarkMode } catch (_: Throwable) { false }
            }
            renderer.setDarkMode(dark)
            carContext.getCarService(androidx.car.app.ScreenManager::class.java).top.invalidate()
        }
    }

    override fun onCreateScreen(intent: Intent): Screen {
        safely("dark mode") { renderer.setDarkMode(carContext.isDarkMode) }
        val home = GCMHomeScreen(carContext, this)
        val target = extractNavTarget(intent)
        if (target != null) {
            return try {
                carContext.getCarService(androidx.car.app.ScreenManager::class.java).push(home)
                createNavTargetScreen(target)
            } catch (t: Throwable) {
                android.util.Log.e("GCMCarSession", "Could not open navigation intent screen", t)
                home
            }
        }
        return home
    }

    override fun onNewIntent(intent: Intent) {
        val target = extractNavTarget(intent) ?: return
        safely("new nav intent") {
            if (guiding) endGuidance()
            val sm = carContext.getCarService(androidx.car.app.ScreenManager::class.java)
            sm.popToRoot()
            sm.push(createNavTargetScreen(target))
        }
    }

    private fun extractNavTarget(intent: Intent?): GCMNavTarget? {
        if (intent == null) return null
        val action = intent.action
        val uri = intent.dataString
        val isNavAction = action == androidx.car.app.CarContext.ACTION_NAVIGATE ||
            (action == Intent.ACTION_VIEW && (intent.data?.scheme.equals("geo", ignoreCase = true) ||
                intent.data?.scheme.equals("google.navigation", ignoreCase = true)))
        if (!isNavAction && uri.isNullOrBlank()) return null
        return GCMJson.parseNavTarget(uri)
    }

    private fun createNavTargetScreen(target: GCMNavTarget): Screen {
        if (target.hasCoordinates && !target.hasQuery) {
            val place = GCMPlace(
                name = target.label?.ifBlank { "Destination" } ?: "Destination",
                sub = "",
                lat = target.lat!!,
                lon = target.lon!!,
            )
            return startPreviewScreen(place)
        }
        return GCMNavIntentScreen(carContext, this, target)
    }

    fun startLocation() {
        val fine = ContextCompat.checkSelfPermission(carContext, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(carContext, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!fine && !coarse) return
        val client = LocationServices.getFusedLocationProviderClient(carContext)
        val req = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L).setMinUpdateIntervalMillis(500L).build()
        val cb = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                val loc = result.lastLocation ?: return
                onLocation(loc)
            }
        }
        locCallback = cb
        try {
            client.requestLocationUpdates(req, cb, Looper.getMainLooper())
        } catch (_: SecurityException) {
        }
    }

    fun onLocation(loc: Location) {
        if (testDrive) return
        lastLat = loc.latitude
        lastLon = loc.longitude
        lastCourse = if (loc.hasBearing()) loc.bearing.toDouble() else lastCourse
        lastSpeed = if (loc.hasSpeed()) loc.speed.toDouble() else lastSpeed
        renderer.setPuck(lastLat, lastLon, lastCourse)
        if (guiding) sendNavFix()
    }

    fun preview(place: GCMPlace) {
        val screen = startPreviewScreen(place)
        carContext.getCarService(androidx.car.app.ScreenManager::class.java).push(screen)
    }

    private fun startPreviewScreen(place: GCMPlace): GCMPreviewScreen {
        dest = place
        plan = null
        renderer.route = emptyList()
        renderer.setCenter(place.lat, place.lon, keepFollow = false)
        val screen = GCMPreviewScreen(carContext, this)
        val from = JSONObject().put("lat", lastLat).put("lon", lastLon)
        val to = JSONObject().put("lat", place.lat).put("lon", place.lon)
        GCMBridge.call(
            "plan(from,to,mode,allowRisky,heading,dest)",
            mapOf("from" to from, "to" to to, "mode" to "lsv", "allowRisky" to false, "heading" to (lastCourse ?: JSONObject.NULL), "dest" to place.name),
        ) { raw ->
            val p = GCMJson.parsePlan(raw)
            plan = p
            renderer.route = p?.line ?: emptyList()
            renderer.follow = false
            if (p != null && p.line.isNotEmpty()) {
                renderer.setCenter(p.line[p.line.size / 2].lat, p.line[p.line.size / 2].lon, keepFollow = false)
            }
            renderer.draw()
            screen.invalidate()
        }
        return screen
    }

    fun startGuidance() {
        val p = plan ?: return
        if (!p.ok) return
        guiding = true
        renderer.route = p.line
        renderer.follow = true
        GCMBridge.call("navStart()") { raw ->
            val say = GCMJson.obj(raw)?.optString("say")
            voice?.speak(say)
        }
        try {
            carContext.getCarService(NavigationManager::class.java).navigationStarted()
        } catch (_: Exception) {
        }
        try {
            carContext.startService(Intent(carContext, GCMNavService::class.java))
        } catch (_: Exception) {
        }
        GCMBridge.track("route_started")
        updateTrip()
        carContext.getCarService(androidx.car.app.ScreenManager::class.java).push(GCMNavScreen(carContext, this))
        sendNavFix()
    }

    fun sendNavFix() {
        if (!guiding) return
        val fix = JSONObject()
            .put("lat", lastLat)
            .put("lon", lastLon)
            .put("course", lastCourse ?: -1)
            .put("speed", lastSpeed ?: -1)
            .put("accuracy", 8)
            .put("t", System.currentTimeMillis())
        GCMBridge.call("navFix(f)", mapOf("f" to fix)) { raw ->
            val nav = GCMJson.parseNavFix(raw) ?: return@call
            lastFix = nav
            nav.say?.let { voice?.speak(it) }
            if (nav.rerouteReason != null) {
                reroute(nav.rerouteCourse)
                return@call
            }
            if (nav.arrived) {
                voice?.speak("You have arrived")
                val miles = plan?.miles ?: 0.0
                GCMBridge.track("route_completed", JSONObject().put("mi", miles))
                endGuidance()
                return@call
            }
            updateTrip()
            carContext.getCarService(androidx.car.app.ScreenManager::class.java).top.invalidate()
        }
    }

    private fun reroute(course: Double?) {
        val d = dest ?: return
        voice?.speak("Rerouting")
        val from = JSONObject().put("lat", lastLat).put("lon", lastLon)
        val to = JSONObject().put("lat", d.lat).put("lon", d.lon)
        GCMBridge.call(
            "plan(from,to,mode,allowRisky,heading,dest)",
            mapOf("from" to from, "to" to to, "mode" to "lsv", "allowRisky" to false, "heading" to (course ?: lastCourse ?: JSONObject.NULL), "dest" to d.name),
        ) { raw ->
            val p = GCMJson.parsePlan(raw) ?: return@call
            if (!p.ok) return@call
            plan = p
            renderer.route = p.line
            GCMBridge.call("navStart()") { }
            updateTrip()
        }
    }

    fun updateTrip() {
        val p = plan ?: return
        val nav = lastFix
        val idx = (nav?.idx ?: 0).coerceIn(0, maxOf(0, p.maneuvers.size - 1))
        val trip = Trip.Builder()
        if (p.maneuvers.isNotEmpty()) {
            val cur = p.maneuvers[idx]
            val step = GCMStepMap.step(cur, GCMStepMap.icon(carContext, cur.type))
            val dist = Distance.create(maxOf(0.0, (nav?.toNext ?: cur.toMeters).toDouble()), Distance.UNIT_METERS)
            trip.addStep(step, TravelEstimate.Builder(dist, DateTimeWithZone.create(System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(((nav?.toNext ?: 30) / 8).toLong()), TimeZone.getDefault())).build())
            if (idx + 1 < p.maneuvers.size) {
                val nxt = p.maneuvers[idx + 1]
                trip.addStep(
                    GCMStepMap.step(nxt, GCMStepMap.icon(carContext, nxt.type)),
                    TravelEstimate.Builder(
                        Distance.create(maxOf(0.0, nxt.toMeters), Distance.UNIT_METERS),
                        DateTimeWithZone.create(System.currentTimeMillis() + 60000, TimeZone.getDefault()),
                    ).build(),
                )
            }
        }
        dest?.let {
            trip.addDestination(
                Destination.Builder().setName(it.name).setAddress(it.sub.ifBlank { it.name }).build(),
                TravelEstimate.Builder(
                    Distance.create(maxOf(0.0, (nav?.remaining ?: p.meters.toInt()).toDouble()), Distance.UNIT_METERS),
                    DateTimeWithZone.create(System.currentTimeMillis() + TimeUnit.MINUTES.toMillis(p.minutes.toLong().coerceAtLeast(1)), TimeZone.getDefault()),
                ).setRemainingTimeSeconds(TimeUnit.MINUTES.toSeconds(p.minutes.toLong().coerceAtLeast(1))).build(),
            )
        }
        try {
            carContext.getCarService(NavigationManager::class.java).updateTrip(trip.build())
        } catch (_: Exception) {
        }
    }

    fun endGuidance() {
        guiding = false
        stopTestDrive()
        GCMBridge.call("navEnd()") { }
        try {
            carContext.getCarService(NavigationManager::class.java).navigationEnded()
        } catch (_: Exception) {
        }
        try {
            carContext.stopService(Intent(carContext, GCMNavService::class.java))
        } catch (_: Exception) {
        }
        renderer.route = emptyList()
        lastFix = null
        voice?.stop()
    }

    fun startTestDrive() {
        val line = plan?.line ?: return
        if (line.size < 2) return
        if (!guiding) startGuidance()
        testDrive = true
        testIndex = 0
        val tick = object : Runnable {
            override fun run() {
                if (!testDrive || testIndex >= line.size) {
                    testDrive = false
                    return
                }
                val pt = line[testIndex]
                lastLat = pt.lat
                lastLon = pt.lon
                if (testIndex + 1 < line.size) {
                    lastCourse = bearing(pt, line[testIndex + 1])
                }
                lastSpeed = 6.0
                renderer.setPuck(lastLat, lastLon, lastCourse)
                sendNavFix()
                testIndex += 1
                main.postDelayed(this, 700)
            }
        }
        testTick = tick
        main.post(tick)
    }

    fun stopTestDrive() {
        testDrive = false
        testTick?.let { main.removeCallbacks(it) }
        testTick = null
    }

    private fun stopLocation() {
        val cb = locCallback ?: return
        LocationServices.getFusedLocationProviderClient(carContext).removeLocationUpdates(cb)
        locCallback = null
    }

    companion object {
        fun bearing(a: GCMLatLon, b: GCMLatLon): Double {
            val r = Math.PI / 180.0
            val y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r)
            val x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r)
            return (Math.toDegrees(Math.atan2(y, x)) + 360.0) % 360.0
        }
    }
}
