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
        GCMBridge.init(this)
        GCMBridge.ensureHeadless(this)
        return GCMCarSession()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        GCMBridge.ensureHeadless(this)
        return super.onStartCommand(intent, flags, startId)
    }
}
