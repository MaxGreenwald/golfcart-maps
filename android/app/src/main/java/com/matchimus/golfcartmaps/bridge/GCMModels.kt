package com.matchimus.golfcartmaps.bridge

import org.json.JSONArray
import org.json.JSONObject

data class GCMLatLon(val lat: Double, val lon: Double)

data class GCMManeuver(
    val type: String,
    val text: String,
    val short: String,
    val road: String,
    val meters: Double,
    val toMeters: Double,
    val turn: Double,
    val lat: Double,
    val lon: Double,
)

data class GCMPlan(
    val ok: Boolean,
    val reason: String?,
    val meters: Double,
    val miles: Double,
    val minutes: Double,
    val line: List<GCMLatLon>,
    val maneuvers: List<GCMManeuver>,
)

data class GCMNavFix(
    val idx: Int,
    val off: Int,
    val along: Int,
    val toNext: Int,
    val remaining: Int,
    val arrived: Boolean,
    val bearing: Int?,
    val course: Int?,
    val rerouteReason: String?,
    val rerouteCourse: Double?,
    val say: String?,
)

data class GCMRegion(
    val id: String,
    val name: String,
    val lat: Double,
    val lon: Double,
    val hidden: Boolean,
)

data class GCMPlace(
    val name: String,
    val sub: String,
    val lat: Double,
    val lon: Double,
)

data class GCMNavTarget(
    val query: String?,
    val lat: Double?,
    val lon: Double?,
    val label: String?,
) {
    val hasCoordinates: Boolean get() = lat != null && lon != null
    val hasQuery: Boolean get() = !query.isNullOrBlank()
}

data class GCMStatus(
    val region: String?,
    val regionName: String?,
    val center: GCMLatLon?,
    val regions: List<GCMRegion>,
)

data class GCMOverlay(
    val ok: List<List<GCMLatLon>>,
    val bad: List<List<GCMLatLon>>,
)

object GCMJson {
    fun obj(raw: Any?): JSONObject? = when (raw) {
        null, JSONObject.NULL -> null
        is JSONObject -> raw
        is String -> try {
            if (raw == "null" || raw.isBlank()) null else JSONObject(raw)
        } catch (_: Exception) {
            null
        }
        else -> try {
            JSONObject(raw.toString())
        } catch (_: Exception) {
            null
        }
    }

    fun arr(raw: Any?): JSONArray? = when (raw) {
        null, JSONObject.NULL -> null
        is JSONArray -> raw
        is String -> try {
            JSONArray(raw)
        } catch (_: Exception) {
            null
        }
        else -> null
    }

    fun parsePlan(raw: Any?): GCMPlan? {
        val d = obj(raw) ?: return null
        if (!d.optBoolean("ok", false)) {
            return GCMPlan(false, d.optString("reason", "No legal route"), 0.0, 0.0, 0.0, emptyList(), emptyList())
        }
        return GCMPlan(
            ok = true,
            reason = null,
            meters = d.optDouble("meters", 0.0),
            miles = d.optDouble("miles", 0.0),
            minutes = d.optDouble("minutes", 1.0),
            line = latLonLine(d.optJSONArray("line")),
            maneuvers = maneuvers(d.optJSONArray("maneuvers")),
        )
    }

    fun parseNavFix(raw: Any?): GCMNavFix? {
        val d = obj(raw) ?: return null
        val rr = d.optJSONObject("reroute")
        return GCMNavFix(
            idx = d.optInt("idx", 0),
            off = d.optInt("off", 0),
            along = d.optInt("along", 0),
            toNext = d.optInt("toNext", 0),
            remaining = d.optInt("remaining", 0),
            arrived = d.optBoolean("arrived", false),
            bearing = if (d.isNull("bearing")) null else d.optInt("bearing"),
            course = if (d.isNull("course")) null else d.optInt("course"),
            rerouteReason = rr?.optString("reason"),
            rerouteCourse = if (rr != null && rr.has("course") && !rr.isNull("course")) rr.optDouble("course") else null,
            say = if (d.isNull("say")) null else d.optString("say").ifBlank { null },
        )
    }

    fun parseStatus(raw: Any?): GCMStatus? {
        val d = obj(raw) ?: return null
        val regions = mutableListOf<GCMRegion>()
        val arr = d.optJSONArray("regions") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val r = arr.optJSONObject(i) ?: continue
            val c = r.optJSONArray("center")
            val lat = if (c != null && c.length() >= 2) c.optDouble(0) else 0.0
            val lon = if (c != null && c.length() >= 2) c.optDouble(1) else 0.0
            regions.add(
                GCMRegion(
                    id = r.optString("id"),
                    name = r.optString("name", r.optString("id")),
                    lat = lat,
                    lon = lon,
                    hidden = r.optBoolean("hidden", false),
                ),
            )
        }
        val centerArr = d.optJSONArray("center")
        val center = if (centerArr != null && centerArr.length() >= 2) {
            GCMLatLon(centerArr.optDouble(0), centerArr.optDouble(1))
        } else null
        return GCMStatus(
            region = d.optString("region").ifBlank { null },
            regionName = d.optString("regionName").ifBlank { null },
            center = center,
            regions = regions.filter { !it.hidden && it.id.isNotBlank() },
        )
    }

    fun parsePlaces(raw: Any?): List<GCMPlace> {
        val arr = arr(raw) ?: obj(raw)?.optJSONArray("stops") ?: return emptyList()
        val out = mutableListOf<GCMPlace>()
        for (i in 0 until arr.length()) {
            val p = arr.optJSONObject(i) ?: continue
            if (!p.has("lat") || !p.has("lon")) continue
            out.add(
                GCMPlace(
                    name = p.optString("name", "Place"),
                    sub = p.optString("sub", p.optString("category")),
                    lat = p.optDouble("lat"),
                    lon = p.optDouble("lon"),
                ),
            )
        }
        return out
    }

    fun parseOverlay(raw: Any?): GCMOverlay {
        val d = obj(raw) ?: return GCMOverlay(emptyList(), emptyList())
        return GCMOverlay(polyList(d.optJSONArray("ok")), polyList(d.optJSONArray("bad")))
    }

    private fun validLatLon(lat: Double?, lon: Double?): Pair<Double, Double>? {
        if (lat == null || lon == null || !lat.isFinite() || !lon.isFinite()) return null
        if (lat < -90.0 || lat > 90.0 || lon < -180.0 || lon > 180.0) return null
        return lat to lon
    }

    private fun decodeUriComponent(raw: String): String {
        return try {
            java.net.URLDecoder.decode(raw, "UTF-8").trim()
        } catch (_: Exception) {
            raw.replace('+', ' ').trim()
        }
    }

    private fun extractQueryParam(queryPart: String?, name: String): String? {
        if (queryPart.isNullOrBlank()) return null
        for (pair in queryPart.split('&')) {
            val eq = pair.indexOf('=')
            if (eq <= 0) continue
            val k = pair.substring(0, eq)
            if (k.equals(name, ignoreCase = true)) {
                val v = decodeUriComponent(pair.substring(eq + 1))
                if (v.isNotBlank()) return v
            }
        }
        return null
    }

    /**
     * Parses Android Auto navigation URIs (geo:lat,lon, geo:lat,lon?q=Name,
     * geo:0,0?q=Place+Name, geo:0,0?q=lat,lon(Label), google.navigation:q=...).
     * Treats (0.0, 0.0) in geo:0,0?... as unspecified coordinates rather than Null Island.
     */
    fun parseNavTarget(uri: String?): GCMNavTarget? {
        if (uri.isNullOrBlank()) return null
        val u = uri.trim()
        val coordLabelRe = Regex("""^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*(?:\((.*)\))?\s*$""")

        if (u.startsWith("geo:", ignoreCase = true)) {
            val body = u.substring(4)
            val qIdx = body.indexOf('?')
            val coordPart = (if (qIdx >= 0) body.substring(0, qIdx) else body).trim()
            val queryPart = if (qIdx >= 0) body.substring(qIdx + 1) else null

            var baseLat: Double? = null
            var baseLon: Double? = null
            if (coordPart.isNotBlank()) {
                val parts = coordPart.split(',')
                if (parts.size >= 2) {
                    val lat = parts[0].trim().toDoubleOrNull()
                    val lon = parts[1].trim().toDoubleOrNull()
                    val valid = validLatLon(lat, lon)
                    if (valid != null && !(valid.first == 0.0 && valid.second == 0.0)) {
                        baseLat = valid.first
                        baseLon = valid.second
                    }
                }
            }

            val qRaw = extractQueryParam(queryPart, "q")
            if (qRaw != null) {
                val m = coordLabelRe.matchEntire(qRaw)
                if (m != null) {
                    val valid = validLatLon(m.groupValues[1].toDoubleOrNull(), m.groupValues[2].toDoubleOrNull())
                    if (valid != null && !(valid.first == 0.0 && valid.second == 0.0)) {
                        val label = m.groupValues[3].trim().ifBlank { "Dropped pin" }
                        return GCMNavTarget(query = null, lat = valid.first, lon = valid.second, label = label)
                    }
                }
                return GCMNavTarget(query = qRaw, lat = baseLat, lon = baseLon, label = qRaw)
            }

            if (baseLat != null && baseLon != null) {
                return GCMNavTarget(query = null, lat = baseLat, lon = baseLon, label = "Dropped pin")
            }
            return null
        }

        if (u.startsWith("google.navigation:", ignoreCase = true)) {
            val body = u.substring("google.navigation:".length)
            val qRaw = extractQueryParam(body, "q") ?: return null
            val m = coordLabelRe.matchEntire(qRaw)
            if (m != null) {
                val valid = validLatLon(m.groupValues[1].toDoubleOrNull(), m.groupValues[2].toDoubleOrNull())
                if (valid != null && !(valid.first == 0.0 && valid.second == 0.0)) {
                    val label = m.groupValues[3].trim().ifBlank { "Dropped pin" }
                    return GCMNavTarget(query = null, lat = valid.first, lon = valid.second, label = label)
                }
            }
            return GCMNavTarget(query = qRaw, lat = null, lon = null, label = qRaw)
        }

        val qIdx = u.indexOf('?')
        if (qIdx >= 0) {
            val qRaw = extractQueryParam(u.substring(qIdx + 1), "q")
            if (qRaw != null) {
                val m = coordLabelRe.matchEntire(qRaw)
                if (m != null) {
                    val valid = validLatLon(m.groupValues[1].toDoubleOrNull(), m.groupValues[2].toDoubleOrNull())
                    if (valid != null && !(valid.first == 0.0 && valid.second == 0.0)) {
                        val label = m.groupValues[3].trim().ifBlank { "Dropped pin" }
                        return GCMNavTarget(query = null, lat = valid.first, lon = valid.second, label = label)
                    }
                }
            }
        }
        return null
    }

    fun parseNavIntent(uri: String?): GCMPlace? {
        val target = parseNavTarget(uri) ?: return null
        val lat = target.lat ?: return null
        val lon = target.lon ?: return null
        return GCMPlace(target.label?.ifBlank { "Dropped pin" } ?: "Dropped pin", "", lat, lon)
    }

    private fun maneuvers(arr: JSONArray?): List<GCMManeuver> {
        if (arr == null) return emptyList()
        val out = mutableListOf<GCMManeuver>()
        for (i in 0 until arr.length()) {
            val m = arr.optJSONObject(i) ?: continue
            out.add(
                GCMManeuver(
                    type = m.optString("type", "straight"),
                    text = m.optString("text"),
                    short = m.optString("short", m.optString("text")),
                    road = m.optString("road"),
                    meters = m.optDouble("meters", 0.0),
                    toMeters = m.optDouble("toMeters", 0.0),
                    turn = m.optDouble("turn", 0.0),
                    lat = m.optDouble("lat"),
                    lon = m.optDouble("lon"),
                ),
            )
        }
        return out
    }

    private fun latLonLine(arr: JSONArray?): List<GCMLatLon> {
        if (arr == null) return emptyList()
        val out = mutableListOf<GCMLatLon>()
        for (i in 0 until arr.length()) {
            val p = arr.optJSONArray(i) ?: continue
            if (p.length() < 2) continue
            out.add(GCMLatLon(p.optDouble(0), p.optDouble(1)))
        }
        return out
    }

    private fun polyList(arr: JSONArray?): List<List<GCMLatLon>> {
        if (arr == null) return emptyList()
        val out = mutableListOf<List<GCMLatLon>>()
        for (i in 0 until arr.length()) {
            val line = latLonLine(arr.optJSONArray(i))
            if (line.size >= 2) out.add(line)
        }
        return out
    }
}
