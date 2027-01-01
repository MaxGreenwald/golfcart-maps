package com.matchimus.golfcartmaps

import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity
import com.matchimus.golfcartmaps.bridge.GCMBridge
import com.matchimus.golfcartmaps.pay.GCMExternalLinksPlugin

class MainActivity : BridgeActivity() {
    // True while the web app is in live navigation and asked to keep the screen awake.
    @Volatile private var keepAwake = false

    /**
     * Exposed to the WebView as window.GCMNativeWakeHost. public/native.js wraps it so the web app's
     * notifyNativeWake(on) call, window.GCMNativeWake(on), reaches set(on).
     */
    inner class WakeBridge {
        @JavascriptInterface
        fun set(on: Boolean) {
            keepAwake = on
            runOnUiThread { applyKeepAwake() }
        }
    }

    /**
     * Runs before any page script on every page (index.html and pages such as p.html that do not load native.js),
     * and defines window.GCMNativeWake(on) as a function that forwards to the native host.
     */
    private fun installWakeWrapper(wv: android.webkit.WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        try {
            WebViewCompat.addDocumentStartJavaScript(wv, WAKE_WRAPPER, setOf("*"))
        } catch (_: Exception) {
            try {
                WebViewCompat.addDocumentStartJavaScript(wv, WAKE_WRAPPER, setOf("https://localhost"))
            } catch (_: Exception) {
            }
        }
    }

    private fun applyKeepAwake() {
        if (keepAwake) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    companion object {
        private const val WAKE_WRAPPER =
            "(function(){try{var h=window.GCMNativeWakeHost;if(h&&typeof h.set==='function'&&typeof window.GCMNativeWake!=='function'){window.GCMNativeWake=function(on){try{h.set(!!on)}catch(e){}}}}catch(e){}})();"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(GCMExternalLinksPlugin::class.java)
        super.onCreate(savedInstanceState)
        GCMBridge.init(this)
        bridge?.webView?.let { wv ->
            wv.addJavascriptInterface(WakeBridge(), "GCMNativeWakeHost")
            installWakeWrapper(wv)
        }
        enableEdgeToEdge()
        val root = findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val wv = bridge?.webView
                if (wv == null) {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    return
                }
                wv.evaluateJavascript("(window.gcmAndroidBack&&window.gcmAndroidBack())===true") { closed ->
                    if (closed == "true") return@evaluateJavascript
                    if (wv.canGoBack()) wv.goBack()
                    else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        })
    }

    override fun onResume() {
        super.onResume()
        GCMBridge.attachPhone(bridge?.webView)
        applyKeepAwake()
    }

    override fun onPause() {
        // Never hold the screen on while the app is in the background.
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        super.onPause()
    }

    override fun onDestroy() {
        keepAwake = false
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        GCMBridge.detachPhone(bridge?.webView)
        super.onDestroy()
    }
}
