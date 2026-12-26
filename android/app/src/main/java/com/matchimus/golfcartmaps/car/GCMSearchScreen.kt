package com.matchimus.golfcartmaps.car

import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.ItemList
import androidx.car.app.model.Row
import androidx.car.app.model.SearchTemplate
import androidx.car.app.model.Template
import com.matchimus.golfcartmaps.bridge.GCMBridge
import com.matchimus.golfcartmaps.bridge.GCMJson
import com.matchimus.golfcartmaps.bridge.GCMPlace

class GCMSearchScreen(carContext: CarContext, private val session: GCMCarSession) : Screen(carContext) {
    private var query = ""
    private var results: List<GCMPlace> = emptyList()

    override fun onGetTemplate(): Template {
        return GCMCarTemplates.safe(carContext, needsMapWithContent = false, preferred = { buildTemplate() }, fallback = { buildTemplate() })
    }

    private fun buildTemplate(): Template {
        val list = ItemList.Builder()
        if (results.isEmpty()) {
            list.setNoItemsMessage(if (query.isBlank()) "Type a place name" else "No matches nearby")
        } else {
            results.take(6).forEach { place ->
                list.addItem(
                    Row.Builder()
                        .setTitle(place.name)
                        .addText(place.sub.ifBlank { "Destination" })
                        .setOnClickListener { session.preview(place) }
                        .build(),
                )
            }
        }
        return SearchTemplate.Builder(object : SearchTemplate.SearchCallback {
            override fun onSearchTextChanged(searchText: String) {
                query = searchText
                runSearch(searchText)
            }
            override fun onSearchSubmitted(searchText: String) {
                query = searchText
                runSearch(searchText)
            }
        })
            .setHeaderAction(Action.BACK)
            .setShowKeyboardByDefault(true)
            .setItemList(list.build())
            .setSearchHint("Search places")
            .build()
    }

    private fun runSearch(q: String) {
        if (q.isBlank()) {
            results = emptyList()
            invalidate()
            return
        }
        GCMBridge.call("search(q,lat,lon)", mapOf("q" to q, "lat" to session.lastLat, "lon" to session.lastLon)) { raw ->
            results = GCMJson.parsePlaces(raw)
            invalidate()
        }
    }
}
