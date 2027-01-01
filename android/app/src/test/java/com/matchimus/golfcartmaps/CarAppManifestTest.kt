package com.matchimus.golfcartmaps

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class CarAppManifestTest {
    private fun manifest(): String {
        val candidates = listOf(
            File("src/main/AndroidManifest.xml"),
            File("app/src/main/AndroidManifest.xml"),
            File("android/app/src/main/AndroidManifest.xml"),
        )
        val file = candidates.first { it.exists() }
        return file.readText()
    }

    @Test
    fun declaresNavigationCarAppServiceAndPermissions() {
        val xml = manifest()
        assertTrue(xml.contains("androidx.car.app.CarAppService"))
        assertTrue(xml.contains("androidx.car.app.category.NAVIGATION"))
        assertTrue(xml.contains("androidx.car.app.NAVIGATION_TEMPLATES"))
        assertTrue(xml.contains("androidx.car.app.MAP_TEMPLATES"))
        assertTrue(xml.contains("androidx.car.app.ACCESS_SURFACE"))
        assertTrue(xml.contains("com.google.android.gms.car.application"))
        assertTrue(xml.contains("@xml/automotive_app_desc"))
        assertTrue(xml.contains("com.matchimus.golfcartmaps") || xml.contains(".car.GCMCarAppService"))
        assertTrue(xml.contains("ACCESS_FINE_LOCATION"))
        assertTrue(xml.contains("FOREGROUND_SERVICE_LOCATION"))
        assertTrue(xml.contains("google.navigation"))
        // Google Play rejected versionCode 4 because this was missing (Dec 25 2026).
        assertTrue(xml.contains("androidx.car.app.minCarApiLevel"))
        assertTrue(xml.contains("android:exported=\"true\""))
        // Google Play rejected versionCode 5 because CarAppService did not handle navigation intents (Dec 31 2026).
        assertTrue(xml.contains("androidx.car.app.action.NAVIGATE"))
        assertTrue(xml.contains("android:scheme=\"geo\""))
    }

    @Test
    fun automotiveDescriptorUsesTemplate() {
        val candidates = listOf(
            File("src/main/res/xml/automotive_app_desc.xml"),
            File("app/src/main/res/xml/automotive_app_desc.xml"),
        )
        val xml = candidates.first { it.exists() }.readText()
        assertTrue(xml.contains("uses name=\"template\""))
    }
}
