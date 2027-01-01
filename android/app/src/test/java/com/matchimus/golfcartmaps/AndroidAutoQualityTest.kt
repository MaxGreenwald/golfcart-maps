package com.matchimus.golfcartmaps

import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import androidx.car.app.CarContext
import androidx.car.app.ScreenManager
import androidx.car.app.model.ListTemplate
import androidx.car.app.navigation.model.MapWithContentTemplate
import androidx.test.core.app.ApplicationProvider
import com.matchimus.golfcartmaps.car.GCMCarAppService
import com.matchimus.golfcartmaps.car.GCMCarSession
import com.matchimus.golfcartmaps.car.GCMMapPalette
import com.matchimus.golfcartmaps.car.GCMNavIntentScreen
import com.matchimus.golfcartmaps.car.GCMPreviewScreen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Regression tests for the Google Play Android Auto rejections of versionCode 5 (Dec 31 2026):
 * 1. Navigation intents (ACTION_NAVIGATE + geo: URIs) must open search results or a route.
 * 2. Night mode (isDarkMode + onCarConfigurationChanged) must switch to dark background and light text.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AndroidAutoQualityTest {
    private val context get() = ApplicationProvider.getApplicationContext<android.content.Context>()

    @Test
    fun mergedManifestResolvesCarNavigateGeoIntentToCarAppService() {
        val pm = context.packageManager
        val intent = Intent(CarContext.ACTION_NAVIGATE, Uri.parse("geo:0,0?q=Starbucks"))
            .addCategory("androidx.car.app.category.NAVIGATION")
            .setPackage(context.packageName)
        val services = pm.queryIntentServices(intent, PackageManager.GET_META_DATA)
        assertEquals("CarAppService must resolve ACTION_NAVIGATE with geo: scheme", 1, services.size)
        assertEquals("com.matchimus.golfcartmaps.car.GCMCarAppService", services[0].serviceInfo.name)
    }

    @Test
    fun sessionHandlesVoiceNavigationQueryOnCreateScreen() {
        val service = Robolectric.buildService(GCMCarAppService::class.java).create().get()
        val session = service.onCreateSession() as GCMCarSession
        val intent = Intent(CarContext.ACTION_NAVIGATE, Uri.parse("geo:0,0?q=Starbucks"))
        val screen = session.onCreateScreen(intent)
        assertTrue("Query nav intent must open GCMNavIntentScreen", screen is GCMNavIntentScreen)
        val template = screen.onGetTemplate()
        assertNotNull(template)
        assertTrue(template is MapWithContentTemplate || template is ListTemplate)
    }

    @Test
    fun sessionHandlesDirectCoordinateNavigationIntentOnCreateScreen() {
        val service = Robolectric.buildService(GCMCarAppService::class.java).create().get()
        val session = service.onCreateSession() as GCMCarSession
        val intent = Intent(CarContext.ACTION_NAVIGATE, Uri.parse("geo:32.7157,-117.1611"))
        val screen = session.onCreateScreen(intent)
        assertTrue("Coordinate nav intent must open GCMPreviewScreen", screen is GCMPreviewScreen)
        val template = screen.onGetTemplate()
        assertNotNull(template)
        assertTrue(template is MapWithContentTemplate || template is ListTemplate)
    }

    @Test
    fun sessionHandlesNavigationIntentInOnNewIntent() {
        val service = Robolectric.buildService(GCMCarAppService::class.java).create().get()
        val session = service.onCreateSession() as GCMCarSession
        val home = session.onCreateScreen(Intent())
        val sm = session.carContext.getCarService(ScreenManager::class.java)
        sm.push(home)

        session.onNewIntent(Intent(CarContext.ACTION_NAVIGATE, Uri.parse("geo:0,0?q=Coronado")))
        assertTrue("onNewIntent must push GCMNavIntentScreen", sm.top is GCMNavIntentScreen)
    }

    @Test
    fun mapPaletteHasDistinctHighContrastDayAndNightModes() {
        val day = GCMMapPalette.forMode(false)
        val night = GCMMapPalette.forMode(true)
        assertFalse(day.dark)
        assertTrue(night.dark)

        val dayBgLum = GCMMapPalette.relativeLuminance(day.background)
        val dayTextLum = GCMMapPalette.relativeLuminance(day.text)
        assertTrue("Day background must be light (lum=$dayBgLum)", dayBgLum > 0.5)
        assertTrue("Day text must be dark (lum=$dayTextLum)", dayTextLum < 0.2)

        val nightBgLum = GCMMapPalette.relativeLuminance(night.background)
        val nightTextLum = GCMMapPalette.relativeLuminance(night.text)
        assertTrue("Night background must be dark (lum=$nightBgLum)", nightBgLum < 0.05)
        assertTrue("Night text must be light (lum=$nightTextLum)", nightTextLum > 0.7)

        // Dark tile matrix turns bright daytime tiles dark and dark labels light, preserving blue water.
        val m = GCMMapPalette.darkTileMatrix()
        val (wr, wg, wb) = GCMMapPalette.applyMatrix(m, 255, 255, 255)
        assertTrue("White tile pixel becomes dark ($wr,$wg,$wb)", wr < 30 && wg < 30 && wb < 30)
        val (tr, tg, tb) = GCMMapPalette.applyMatrix(m, 40, 40, 40)
        assertTrue("Dark label pixel becomes light ($tr,$tg,$tb)", tr > 160 && tg > 160 && tb > 160)
        val (br, _, bb) = GCMMapPalette.applyMatrix(m, 170, 211, 223)
        assertTrue("Water stays cool blue in dark mode ($br vs $bb)", bb > br)
    }

    @Test
    fun sessionUpdatesRendererDarkModeOnConfigurationChange() {
        val service = Robolectric.buildService(GCMCarAppService::class.java).create().get()
        val session = service.onCreateSession() as GCMCarSession
        val home = session.onCreateScreen(Intent())
        session.carContext.getCarService(ScreenManager::class.java).push(home)

        val nightConfig = Configuration().apply {
            uiMode = Configuration.UI_MODE_NIGHT_YES
        }
        session.onCarConfigurationChanged(nightConfig)
        assertTrue("Renderer must switch to dark mode on night config", session.renderer.isDarkMode)

        val dayConfig = Configuration().apply {
            uiMode = Configuration.UI_MODE_NIGHT_NO
        }
        session.onCarConfigurationChanged(dayConfig)
        assertFalse("Renderer must switch back to day mode on day config", session.renderer.isDarkMode)
    }
}
