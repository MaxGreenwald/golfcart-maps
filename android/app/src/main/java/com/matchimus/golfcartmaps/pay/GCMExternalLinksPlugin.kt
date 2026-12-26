package com.matchimus.golfcartmaps.pay

import android.content.Intent
import android.net.Uri
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Opens the $1/month map plan outside the WebView.
 * After Play Console enrollment, swap the ACTION_VIEW body for the External Content Links API.
 */
@CapacitorPlugin(name = "GCMExternalLinks")
class GCMExternalLinksPlugin : Plugin() {
    @PluginMethod
    fun openUpgrade(call: PluginCall) {
        val url = call.getString("url") ?: UPGRADE_URL
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            call.resolve()
        } catch (e: Exception) {
            call.reject(e.message ?: "Could not open the browser")
        }
    }

    companion object {
        const val UPGRADE_URL = "https://golfcartmap.com/?upgrade=map"
    }
}
