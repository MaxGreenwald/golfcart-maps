package com.matchimus.golfcartmaps.car

import android.content.Context
import android.speech.tts.TextToSpeech
import java.util.Locale

class GCMVoice(context: Context) : TextToSpeech.OnInitListener {
    private val tts = TextToSpeech(context.applicationContext, this)
    @Volatile private var ready = false
    @Volatile var muted = false
    private var last = ""
    private var lastAt = 0L

    override fun onInit(status: Int) {
        ready = status == TextToSpeech.SUCCESS
        if (ready) tts.language = Locale.US
    }

    fun speak(text: String?) {
        if (muted || !ready || text.isNullOrBlank()) return
        val now = System.currentTimeMillis()
        if (text == last && now - lastAt < 2500) return
        last = text
        lastAt = now
        tts.speak(text, TextToSpeech.QUEUE_ADD, null, "gcm-$now")
    }

    fun stop() {
        tts.stop()
    }

    fun shutdown() {
        tts.stop()
        tts.shutdown()
    }
}
