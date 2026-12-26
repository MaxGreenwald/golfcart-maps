package com.matchimus.golfcartmaps

import android.content.Intent
import android.content.pm.PackageManager
import androidx.car.app.AppInfo
import androidx.car.app.CarAppService
import androidx.car.app.model.ListTemplate
import androidx.car.app.navigation.model.MapWithContentTemplate
import androidx.car.app.validation.HostValidator
import androidx.test.core.app.ApplicationProvider
import com.matchimus.golfcartmaps.car.GCMCarAppService
import com.matchimus.golfcartmaps.car.GCMCarSession
import com.matchimus.golfcartmaps.car.GCMHomeScreen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * Regression tests for the Google Play rejection of versionCode 4 (Dec 25 2026):
 * "Your application returns an error message when try to open in Android Auto".
 * Root cause: the manifest did not declare androidx.car.app.minCarApiLevel, so the Car App Library
 * threw "Min API level not declared in manifest" during the Android Auto handshake.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AndroidAutoStartupTest {
    private val context get() = ApplicationProvider.getApplicationContext<android.content.Context>()

    @Test
    fun carAppLibraryCanReadTheDeclaredMinCarApiLevel() {
        // Throws IllegalArgumentException("Min API level not declared in manifest") when missing.
        val info = AppInfo.create(context)
        assertTrue("minCarApiLevel must be declared", info.minCarAppApiLevel >= 1)
        assertEquals("minCarApiLevel 1 keeps every Android Auto host compatible", 1, info.minCarAppApiLevel)
    }

    @Test
    fun mergedManifestDeclaresMinCarApiLevelAndNavigationService() {
        val pm = context.packageManager
        val app = pm.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
        assertNotNull(app.metaData)
        assertTrue(app.metaData.containsKey("androidx.car.app.minCarApiLevel"))
        assertTrue(app.metaData.containsKey("com.google.android.gms.car.application"))

        val intent = Intent(CarAppService.SERVICE_INTERFACE).setPackage(context.packageName)
        val services = pm.queryIntentServices(intent, PackageManager.GET_META_DATA)
        assertEquals(1, services.size)
        val service = services[0].serviceInfo
        assertEquals("com.matchimus.golfcartmaps.car.GCMCarAppService", service.name)
        assertTrue("CarAppService must be exported for Android Auto", service.exported)
    }

    @Test
    fun hostValidatorAcceptsTheAndroidAutoHost() {
        val service = Robolectric.buildService(GCMCarAppService::class.java).create().get()
        val validator = service.createHostValidator()
        assertSame(HostValidator.ALLOW_ALL_HOSTS_VALIDATOR, validator)
    }

    @Test
    fun sessionAndHomeScreenBuildATemplateOnAFreshInstallWithoutLocationPermission() {
        val service = Robolectric.buildService(GCMCarAppService::class.java).create().get()
        val session = service.onCreateSession()
        assertTrue(session is GCMCarSession)
        val screen = session.onCreateScreen(Intent())
        assertTrue(screen is GCMHomeScreen)
        val template = screen.onGetTemplate()
        assertNotNull(template)
        assertTrue(
            "home is a map template or the list fallback",
            template is MapWithContentTemplate || template is ListTemplate,
        )
    }

    @Test
    fun homeScreenSurvivesRepeatedTemplateRequests() {
        val session = GCMCarSession()
        val screen = GCMHomeScreen(session.carContext, session)
        repeat(3) { assertNotNull(screen.onGetTemplate()) }
    }

    @Test
    fun releaseBuildDoesNotStripCarAppClasses() {
        val gradle = listOf(File("build.gradle"), File("app/build.gradle")).first { it.exists() }.readText()
        // minifyEnabled false means R8 never runs; if it is turned on, keep rules must protect androidx.car.app.
        if (Regex("minifyEnabled\\s+true").containsMatchIn(gradle)) {
            val rules = listOf(File("proguard-rules.pro"), File("app/proguard-rules.pro")).first { it.exists() }.readText()
            assertTrue(rules.contains("androidx.car.app"))
            assertTrue(rules.contains("GCMCarAppService"))
        }
    }
}
