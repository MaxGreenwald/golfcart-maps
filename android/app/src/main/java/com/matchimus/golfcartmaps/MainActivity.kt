package com.matchimus.golfcartmaps

import android.os.Bundle
import android.view.View
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity
import com.matchimus.golfcartmaps.bridge.GCMBridge
import com.matchimus.golfcartmaps.pay.GCMExternalLinksPlugin

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(GCMExternalLinksPlugin::class.java)
        super.onCreate(savedInstanceState)
        GCMBridge.init(this)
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
    }

    override fun onDestroy() {
        GCMBridge.detachPhone(bridge?.webView)
        super.onDestroy()
    }
}
