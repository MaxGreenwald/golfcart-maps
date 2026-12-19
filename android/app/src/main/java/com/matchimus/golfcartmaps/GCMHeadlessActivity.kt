package com.matchimus.golfcartmaps

import android.os.Bundle
import android.view.WindowManager
import com.getcapacitor.BridgeActivity
import com.matchimus.golfcartmaps.bridge.GCMBridge

/** Tiny Capacitor WebView so Android Auto can call GCMCarPlay when the phone UI is not running. */
class GCMHeadlessActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setLayout(2, 2)
        window.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
        GCMBridge.attachHeadless(bridge.webView)
    }

    override fun onResume() {
        super.onResume()
        GCMBridge.attachHeadless(bridge.webView)
    }

    override fun onDestroy() {
        GCMBridge.attachHeadless(null)
        super.onDestroy()
    }
}
