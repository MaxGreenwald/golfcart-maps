package com.matchimus.golfcartmaps.car

import android.content.Intent
import android.content.pm.ApplicationInfo
import androidx.car.app.CarAppService
import androidx.car.app.Session
import androidx.car.app.validation.HostValidator
import com.matchimus.golfcartmaps.bridge.GCMBridge

class GCMCarAppService : CarAppService() {
    override fun createHostValidator(): HostValidator {
        return HostValidator.ALLOW_ALL_HOSTS_VALIDATOR
    }

    override fun onCreateSession(): Session {
        // Never let setup failures stop the session from being created.
        try {
            GCMBridge.init(this)
            GCMBridge.ensureHeadless(this)
        } catch (t: Throwable) {
            android.util.Log.e("GCMCarAppService", "Headless web view setup failed", t)
        }
        return GCMCarSession()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        GCMBridge.ensureHeadless(this)
        return super.onStartCommand(intent, flags, startId)
    }
}
