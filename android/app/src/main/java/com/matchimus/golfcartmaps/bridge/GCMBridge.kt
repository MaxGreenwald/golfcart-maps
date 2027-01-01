package com.matchimus.golfcartmaps.bridge

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.matchimus.golfcartmaps.GCMHeadlessActivity
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * Calls window.GCMCarPlay in the Capacitor WebView so Android Auto uses the same
 * router and road rules as the phone and CarPlay apps.
 */
object GCMBridge {
    private val main = Handler(Looper.getMainLooper())
    private val pending = ConcurrentHashMap<Int, (Any?) -> Unit>()
    private val nextId = AtomicInteger(1)
    @Volatile private var phoneView: WebView? = null
    @Volatile private var headlessView: WebView? = null
    @Volatile private var appContext: Context? = null
    private val attached = mutableSetOf<Int>()

    fun init(context: Context) {
        appContext = context.applicationContext
    }

    fun attachPhone(view: WebView?) {
        phoneView = view
        if (view != null) bind(view)
    }

    fun attachHeadless(view: WebView?) {
        headlessView = view
        if (view != null) bind(view)
    }

    fun detachPhone(view: WebView?) {
        if (phoneView === view) phoneView = null
    }

    fun ensureHeadless(context: Context) {
        init(context)
        if (webView() != null) return
        val i = Intent(context, GCMHeadlessActivity::class.java)
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION or Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS)
        try {
            context.startActivity(i)
        } catch (_: Exception) {
        }
    }

    private fun webView(): WebView? = headlessView ?: phoneView

    @SuppressLint("SetJavaScriptEnabled")
    private fun bind(view: WebView) {
        val key = System.identityHashCode(view)
        if (!attached.add(key)) return
        view.settings.javaScriptEnabled = true
        view.addJavascriptInterface(Sink(), "GCMAndroid")
    }

    class Sink {
        @JavascriptInterface
        fun result(id: Int, json: String?) {
            val cb = pending.remove(id) ?: return
            val parsed: Any? = try {
                when {
                    json == null || json == "null" || json == "undefined" -> null
                    json.startsWith("[") -> JSONArray(json)
                    json.startsWith("{") -> JSONObject(json)
                    json == "true" -> true
                    json == "false" -> false
                    else -> json.trim('"')
                }
            } catch (_: Exception) {
                json
            }
            main.post { cb(parsed) }
        }
    }

    fun call(body: String, args: Map<String, Any?> = emptyMap(), tries: Int = 0, done: (Any?) -> Unit) {
        main.post {
            val wv = webView()
            if (wv == null) {
                if (tries < 40) {
                    appContext?.let { ensureHeadless(it) }
                    main.postDelayed({ call(body, args, tries + 1, done) }, 250)
                } else done(null)
                return@post
            }
            bind(wv)
            val url = wv.url
            if ((url.isNullOrBlank() || wv.progress < 100) && tries < 80) {
                main.postDelayed({ call(body, args, tries + 1, done) }, 250)
                return@post
            }
            val id = nextId.getAndIncrement()
            pending[id] = done
            val decl = StringBuilder()
            for ((k, v) in args) {
                decl.append("const ").append(k).append("=").append(jsonLiteral(v)).append(";")
            }
            val js = "(async()=>{let r=null;try{${decl}for(let i=0;i<600&&!window.GCMCarPlay;i++)await new Promise(z=>setTimeout(z,50));" +
                "if(window.GCMCarPlay){r=await GCMCarPlay.$body;}}catch(e){console.error('GCMCarPlay',e)}" +
                "GCMAndroid.result($id,JSON.stringify(r===undefined?null:r));})();"
            wv.evaluateJavascript(js) { err ->
                if (err != null && pending.containsKey(id)) {
                    // evaluateJavascript reports the script result, not thrown errors. Keep the callback.
                }
            }
            main.postDelayed({
                pending.remove(id)?.invoke(null)
            }, 25000)
        }
    }

    fun track(name: String, props: JSONObject = JSONObject()) {
        call("track(n,p)", mapOf("n" to name, "p" to props)) { }
    }

    private fun jsonLiteral(v: Any?): String = when (v) {
        null -> "null"
        is Number, is Boolean -> v.toString()
        is JSONObject, is JSONArray -> v.toString()
        is Map<*, *> -> JSONObject(v.mapKeys { it.key.toString() }).toString()
        else -> JSONObject.quote(v.toString())
    }
}
