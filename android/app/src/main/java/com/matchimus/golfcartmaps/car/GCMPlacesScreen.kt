package com.matchimus.golfcartmaps.car

import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.Header
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.Template
import com.matchimus.golfcartmaps.bridge.GCMBridge
import com.matchimus.golfcartmaps.bridge.GCMJson
import com.matchimus.golfcartmaps.bridge.GCMPlace

class GCMPlacesScreen(carContext: CarContext, private val session: GCMCarSession) : Screen(carContext) {
    private var places: List<GCMPlace> = emptyList()
    private var loaded = false

    init {
        GCMBridge.call("places()") { raw ->
            places = GCMJson.parsePlaces(raw)
            loaded = true
            invalidate()
        }
    }

    override fun onGetTemplate(): Template {
        return GCMCarTemplates.safe(carContext, needsMapWithContent = false, preferred = { buildTemplate() }, fallback = { buildTemplate() })
    }

    private fun buildTemplate(): Template {
        val list = ItemList.Builder()
        if (!loaded) list.setNoItemsMessage("Loading saved places")
        else if (places.isEmpty()) list.setNoItemsMessage("Save Home or a favorite in the phone app")
        else places.take(6).forEach { p ->
            list.addItem(Row.Builder().setTitle(p.name).addText(p.sub.ifBlank { "Saved place" }).setOnClickListener {
                session.preview(p)
            }.build())
        }
        return ListTemplate.Builder()
            .setSingleList(list.build())
            .setHeader(Header.Builder().setTitle("Saved places").setStartHeaderAction(Action.BACK).build())
            .build()
    }
}

class GCMRegionsScreen(carContext: CarContext, private val session: GCMCarSession) : Screen(carContext) {
    private var names: List<Pair<String, Pair<Double, Double>>> = emptyList()
    private var loaded = false

    init {
        GCMBridge.call("status()") { raw ->
            val st = GCMJson.parseStatus(raw)
            names = st?.regions?.map { it.name to (it.lat to it.lon) } ?: emptyList()
            loaded = true
            invalidate()
        }
    }

    override fun onGetTemplate(): Template {
        return GCMCarTemplates.safe(carContext, needsMapWithContent = false, preferred = { buildTemplate() }, fallback = { buildTemplate() })
    }

    private fun buildTemplate(): Template {
        val list = ItemList.Builder()
        if (!loaded) list.setNoItemsMessage("Loading towns")
        else names.take(6).forEach { (name, c) ->
            list.addItem(Row.Builder().setTitle(name).setOnClickListener {
                session.lastLat = c.first
                session.lastLon = c.second
                session.renderer.setCenter(c.first, c.second, keepFollow = false)
                screenManager.pop()
            }.build())
        }
        return ListTemplate.Builder()
            .setSingleList(list.build())
            .setHeader(Header.Builder().setTitle("Towns").setStartHeaderAction(Action.BACK).build())
            .build()
    }
}
