package com.matchimus.golfcartmaps.car

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import androidx.car.app.SurfaceCallback
import androidx.car.app.SurfaceContainer
import com.matchimus.golfcartmaps.bridge.GCMBridge
import com.matchimus.golfcartmaps.bridge.GCMJson
import com.matchimus.golfcartmaps.bridge.GCMLatLon
import com.matchimus.golfcartmaps.bridge.GCMOverlay
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.atan
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sinh
import kotlin.math.tan

class GCMMapRenderer : SurfaceCallback {
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newFixedThreadPool(3)
    private val tiles = LruCache<String, Bitmap>(80)
    private var container: SurfaceContainer? = null
    private var visible = Rect()
    var isDarkMode: Boolean = false
        private set
    private var theme: GCMMapTheme = GCMMapPalette.DAY
    var lat = 32.84
    var lon = -117.27
    var zoom = 14.0
    var heading = 0.0
    var follow = true
    var puckLat: Double? = null
    var puckLon: Double? = null
    var route: List<GCMLatLon> = emptyList()
    var overlay: GCMOverlay = GCMOverlay(emptyList(), emptyList())
    private var lastOverlayAt = 0L
    private val tilePaint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val darkFilter = ColorMatrixColorFilter(ColorMatrix(GCMMapPalette.darkTileMatrix()))
    private val okPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = theme.legalRoad
        strokeWidth = 5f
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val badPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = theme.avoidRoad
        strokeWidth = 5f
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val routeCasingPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = theme.routeCasing
        strokeWidth = 14f
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val routePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = theme.routeLine
        strokeWidth = 10f
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val puckFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = theme.puckFill }
    private val puckStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = theme.puckStroke
        style = Paint.Style.STROKE
        strokeWidth = 4f
    }

    fun setDarkMode(dark: Boolean) {
        isDarkMode = dark
        theme = GCMMapPalette.forMode(dark)
        tilePaint.colorFilter = if (dark) darkFilter else null
        okPaint.color = theme.legalRoad
        badPaint.color = theme.avoidRoad
        routeCasingPaint.color = theme.routeCasing
        routePaint.color = theme.routeLine
        puckFill.color = theme.puckFill
        puckStroke.color = theme.puckStroke
        draw()
    }

    override fun onSurfaceAvailable(surfaceContainer: SurfaceContainer) {
        container = surfaceContainer
        draw()
        requestOverlay()
    }

    override fun onSurfaceDestroyed(surfaceContainer: SurfaceContainer) {
        container = null
    }

    override fun onVisibleAreaChanged(visibleArea: Rect) {
        visible = visibleArea
        draw()
    }

    override fun onStableAreaChanged(stableArea: Rect) {
        draw()
    }

    override fun onScroll(distanceX: Float, distanceY: Float) {
        follow = false
        val z = zoom.toInt().coerceIn(3, 18)
        val scale = 256.0 * 2.0.pow(zoom - z)
        val x = lonToX(lon, z) * scale - distanceX
        val y = latToY(lat, z) * scale - distanceY
        lon = xToLon(x / scale, z)
        lat = yToLat(y / scale, z)
        draw()
        requestOverlay()
    }

    override fun onScale(focusX: Float, focusY: Float, scaleFactor: Float) {
        zoom = (zoom + ln(scaleFactor.toDouble()) / ln(2.0)).coerceIn(11.0, 18.0)
        draw()
        requestOverlay()
    }

    fun setCenter(newLat: Double, newLon: Double, keepFollow: Boolean = follow) {
        lat = newLat
        lon = newLon
        follow = keepFollow
        draw()
        requestOverlay()
    }

    fun setPuck(newLat: Double, newLon: Double, course: Double?) {
        puckLat = newLat
        puckLon = newLon
        if (course != null) heading = course
        if (follow) {
            lat = newLat
            lon = newLon
        }
        draw()
    }

    fun draw() {
        val c = container ?: return
        val surface = c.surface ?: return
        if (!surface.isValid) return
        val canvas = try {
            surface.lockCanvas(null)
        } catch (_: Exception) {
            null
        } ?: return
        try {
            canvas.drawColor(theme.background)
            drawTiles(canvas, c.width, c.height)
            drawLines(canvas, c.width, c.height, overlay.ok, okPaint)
            drawLines(canvas, c.width, c.height, overlay.bad, badPaint)
            if (route.size >= 2) {
                drawLine(canvas, c.width, c.height, route, routeCasingPaint)
                drawLine(canvas, c.width, c.height, route, routePaint)
            }
            drawPuck(canvas, c.width, c.height)
        } finally {
            try {
                surface.unlockCanvasAndPost(canvas)
            } catch (_: Exception) {
            }
        }
    }

    private fun drawTiles(canvas: Canvas, w: Int, h: Int) {
        val z = zoom.toInt().coerceIn(3, 18)
        val n = 2.0.pow(z)
        val cx = lonToX(lon, z)
        val cy = latToY(lat, z)
        val tilePx = 256.0 * 2.0.pow(zoom - z)
        val left = cx - (w / 2.0) / tilePx
        val top = cy - (h / 2.0) / tilePx
        val x0 = kotlin.math.floor(left).toInt()
        val y0 = kotlin.math.floor(top).toInt()
        val x1 = kotlin.math.ceil(left + w / tilePx).toInt()
        val y1 = kotlin.math.ceil(top + h / tilePx).toInt()
        for (tx in x0..x1) {
            for (ty in y0..y1) {
                if (ty < 0 || ty >= n.toInt()) continue
                val wx = ((tx % n.toInt()) + n.toInt()) % n.toInt()
                val key = "$z/$wx/$ty"
                val bmp = tiles.get(key)
                val dx = ((tx - left) * tilePx).toFloat()
                val dy = ((ty - top) * tilePx).toFloat()
                val dest = Rect(dx.toInt(), dy.toInt(), (dx + tilePx).toInt() + 1, (dy + tilePx).toInt() + 1)
                if (bmp != null) canvas.drawBitmap(bmp, null, dest, tilePaint)
                else fetchTile(key, z, wx, ty)
            }
        }
    }

    private fun fetchTile(key: String, z: Int, x: Int, y: Int) {
        io.execute {
            if (tiles.get(key) != null) return@execute
            try {
                val url = URL("https://tile.openstreetmap.org/$z/$x/$y.png")
                val conn = url.openConnection() as HttpURLConnection
                conn.setRequestProperty("User-Agent", "GolfCartMaps/1.4.1 (https://golfcartmap.com)")
                conn.connectTimeout = 8000
                conn.readTimeout = 8000
                conn.inputStream.use { stream ->
                    val bmp = BitmapFactory.decodeStream(stream) ?: return@execute
                    tiles.put(key, bmp)
                    main.post { draw() }
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun drawLines(canvas: Canvas, w: Int, h: Int, lines: List<List<GCMLatLon>>, paint: Paint) {
        for (line in lines) drawLine(canvas, w, h, line, paint)
    }

    private fun drawLine(canvas: Canvas, w: Int, h: Int, line: List<GCMLatLon>, paint: Paint) {
        if (line.size < 2) return
        val path = Path()
        line.forEachIndexed { i, p ->
            val xy = project(p.lat, p.lon, w, h)
            if (i == 0) path.moveTo(xy.first, xy.second) else path.lineTo(xy.first, xy.second)
        }
        canvas.drawPath(path, paint)
    }

    private fun drawPuck(canvas: Canvas, w: Int, h: Int) {
        val plat = puckLat ?: return
        val plon = puckLon ?: return
        val xy = project(plat, plon, w, h)
        canvas.drawCircle(xy.first, xy.second, 12f, puckFill)
        canvas.drawCircle(xy.first, xy.second, 12f, puckStroke)
    }

    private fun project(plat: Double, plon: Double, w: Int, h: Int): Pair<Float, Float> {
        val z = zoom.toInt().coerceIn(3, 18)
        val tilePx = 256.0 * 2.0.pow(zoom - z)
        val cx = lonToX(lon, z)
        val cy = latToY(lat, z)
        val x = ((lonToX(plon, z) - cx) * tilePx + w / 2.0).toFloat()
        val y = ((latToY(plat, z) - cy) * tilePx + h / 2.0).toFloat()
        return x to y
    }

    private fun requestOverlay() {
        val now = System.currentTimeMillis()
        if (now - lastOverlayAt < 1200) return
        lastOverlayAt = now
        val z = zoom
        val dLat = 0.18 / 2.0.pow(z - 12)
        val dLon = dLat / max(0.2, cos(lat * PI / 180.0))
        val s = lat - dLat
        val n = lat + dLat
        val w = lon - dLon
        val e = lon + dLon
        GCMBridge.call("overlay(s,w,n,e,max)", mapOf("s" to s, "w" to w, "n" to n, "e" to e, "max" to 900)) { raw ->
            overlay = GCMJson.parseOverlay(raw)
            draw()
        }
    }

    companion object {
        fun lonToX(lon: Double, z: Int): Double = (lon + 180.0) / 360.0 * 2.0.pow(z)
        fun latToY(lat: Double, z: Int): Double {
            val r = lat * PI / 180.0
            return (1.0 - ln(tan(r) + 1.0 / cos(r)) / PI) / 2.0 * 2.0.pow(z)
        }
        fun xToLon(x: Double, z: Int): Double = x / 2.0.pow(z) * 360.0 - 180.0
        fun yToLat(y: Double, z: Int): Double {
            val n = PI - 2.0 * PI * y / 2.0.pow(z)
            return 180.0 / PI * atan(sinh(n))
        }
    }
}
