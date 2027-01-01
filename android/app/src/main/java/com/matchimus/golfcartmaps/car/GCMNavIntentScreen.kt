package com.matchimus.golfcartmaps.car

import android.location.Geocoder
import android.os.Handler
import android.os.Looper
import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.ActionStrip
import androidx.car.app.model.Header
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.Template
import androidx.car.app.navigation.model.MapController
import androidx.car.app.navigation.model.MapWithContentTemplate
import com.matchimus.golfcartmaps.bridge.GCMBridge
import com.matchimus.golfcartmaps.bridge.GCMJson
import com.matchimus.golfcartmaps.bridge.GCMNavTarget
import com.matchimus.golfcartmaps.bridge.GCMPlace
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.abs

/**
 * Resolves Android Auto navigation intents (e.g. "Navigate to Starbucks" -> geo:0,0?q=Starbucks)
 * using local town/POI search plus Android Geocoder and Nominatim fallback, then lets the driver
 * pick a destination to route or view the route immediately.
 */
class GCMNavIntentScreen(
    carContext: CarContext,
    private val session: GCMCarSession,
    private val target: GCMNavTarget,
) : Screen(carContext) {
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val queryText = (target.query ?: target.label ?: "").trim()
    private var loading = true
    private var results: List<GCMPlace> = emptyList()
    private var localDone = false
    private var geoDone = false
    private var localResults: List<GCMPlace> = emptyList()
    private var geoResults: List<GCMPlace> = emptyList()

    init {
        startLookup()
    }

    private fun startLookup() {
        val biasLat = target.lat ?: session.lastLat
        val biasLon = target.lon ?: session.lastLon
        if (queryText.isBlank()) {
            loading = false
            return
        }

        // 1. Local golf-cart-town POI/place search via Capacitor bridge
        GCMBridge.call(
            "search(q,lat,lon)",
            mapOf("q" to queryText, "lat" to biasLat, "lon" to biasLon),
        ) { raw ->
            localResults = GCMJson.parsePlaces(raw)
            localDone = true
            mergeAndRefresh()
        }

        // 2. Android Geocoder + Nominatim fallback for general addresses & POIs
        io.execute {
            val found = geocodeFallback(queryText, biasLat, biasLon)
            main.post {
                geoResults = found
                geoDone = true
                mergeAndRefresh()
            }
        }

        // Ensure we never stay stuck on a loading spinner if the headless WebView is slow.
        main.postDelayed({
            if (loading) {
                localDone = true
                geoDone = true
                mergeAndRefresh()
            }
        }, 6500L)
    }

    private fun mergeAndRefresh() {
        val merged = mutableListOf<GCMPlace>()
        fun addUnique(p: GCMPlace) {
            val dup = merged.any {
                abs(it.lat - p.lat) < 0.0005 && abs(it.lon - p.lon) < 0.0005 &&
                    it.name.equals(p.name, ignoreCase = true)
            }
            if (!dup) merged.add(p)
        }
        localResults.forEach(::addUnique)
        geoResults.forEach(::addUnique)
        if (merged.isEmpty() && target.hasCoordinates) {
            addUnique(
                GCMPlace(
                    name = target.label?.ifBlank { queryText } ?: queryText,
                    sub = "Requested location",
                    lat = target.lat!!,
                    lon = target.lon!!,
                ),
            )
        }
        results = merged.take(6)
        if (results.isNotEmpty() || (localDone && geoDone)) {
            loading = false
        }
        results.firstOrNull()?.let { top ->
            session.renderer.setCenter(top.lat, top.lon, keepFollow = false)
        }
        invalidate()
    }

    @Suppress("DEPRECATION")
    private fun geocodeFallback(query: String, biasLat: Double, biasLon: Double): List<GCMPlace> {
        val out = mutableListOf<GCMPlace>()
        try {
            if (Geocoder.isPresent()) {
                val geocoder = Geocoder(carContext, Locale.getDefault())
                val delta = 0.35
                val addresses = geocoder.getFromLocationName(
                    query,
                    5,
                    (biasLat - delta).coerceAtLeast(-90.0),
                    (biasLon - delta).coerceAtLeast(-180.0),
                    (biasLat + delta).coerceAtMost(90.0),
                    (biasLon + delta).coerceAtMost(180.0),
                ) ?: emptyList()
                for (a in addresses) {
                    val title = a.featureName?.takeIf { it.isNotBlank() } ?: query
                    val line = a.getAddressLine(0)?.takeIf { it.isNotBlank() } ?: listOfNotNull(a.locality, a.adminArea).joinToString(", ")
                    out.add(GCMPlace(title, line, a.latitude, a.longitude))
                }
            }
        } catch (_: Throwable) {
        }
        if (out.isNotEmpty()) return out

        // Nominatim fallback with clean timeout when platform Geocoder is unavailable or returns empty
        try {
            val encoded = URLEncoder.encode(query, "UTF-8")
            val d = 0.45
            val viewbox = "${biasLon - d},${biasLat + d},${biasLon + d},${biasLat - d}"
            val url = URL("https://nominatim.openstreetmap.org/search?format=json&limit=5&viewbox=$viewbox&q=$encoded")
            val conn = url.openConnection() as HttpURLConnection
            conn.setRequestProperty("User-Agent", "GolfCartMaps/1.4.1 (https://golfcartmap.com)")
            conn.connectTimeout = 5000
            conn.readTimeout = 5000
            if (conn.responseCode == 200) {
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                val arr = JSONArray(body)
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    val lat = item.optString("lat").toDoubleOrNull() ?: continue
                    val lon = item.optString("lon").toDoubleOrNull() ?: continue
                    val display = item.optString("display_name")
                    val name = item.optString("name").ifBlank { display.substringBefore(',').ifBlank { query } }
                    val sub = display.substringAfter(',', "").trim().take(80)
                    out.add(GCMPlace(name, sub, lat, lon))
                }
            }
        } catch (_: Throwable) {
        }
        return out
    }

    override fun onGetTemplate(): Template {
        return GCMCarTemplates.safe(
            carContext,
            needsMapWithContent = true,
            preferred = { buildMapTemplate() },
            fallback = { buildListTemplate() },
        )
    }

    private fun header(): Header {
        val title = if (queryText.isNotBlank()) queryText else "Navigation"
        return Header.Builder()
            .setTitle(title)
            .setStartHeaderAction(Action.BACK)
            .build()
    }

    private fun buildListTemplate(): ListTemplate {
        val builder = ListTemplate.Builder().setHeader(header())
        if (loading) {
            return builder.setLoading(true).build()
        }
        val list = ItemList.Builder()
        if (results.isEmpty()) {
            list.setNoItemsMessage("No matches found for \"$queryText\"")
            list.addItem(
                Row.Builder()
                    .setTitle("Search places")
                    .addText("Try a different name or address")
                    .setOnClickListener { screenManager.push(GCMSearchScreen(carContext, session)) }
                    .build(),
            )
        } else {
            results.take(6).forEach { place ->
                list.addItem(
                    Row.Builder()
                        .setTitle(place.name)
                        .addText(place.sub.ifBlank { "Tap to preview route" })
                        .setOnClickListener { session.preview(place) }
                        .build(),
                )
            }
        }
        return builder.setSingleList(list.build()).build()
    }

    private fun buildMapTemplate(): Template {
        val content = buildListTemplate()
        val mapStrip = ActionStrip.Builder()
            .addAction(Action.Builder(Action.PAN).build())
            .build()
        return MapWithContentTemplate.Builder()
            .setContentTemplate(content)
            .setMapController(MapController.Builder().setMapActionStrip(mapStrip).build())
            .build()
    }
}
