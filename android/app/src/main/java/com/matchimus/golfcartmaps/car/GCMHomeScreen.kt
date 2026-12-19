package com.matchimus.golfcartmaps.car

import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.ActionStrip
import androidx.car.app.model.CarIcon
import androidx.car.app.model.Header
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.Template
import androidx.car.app.navigation.model.MapWithContentTemplate
import androidx.car.app.navigation.model.MapController
import androidx.core.graphics.drawable.IconCompat
import com.matchimus.golfcartmaps.R

class GCMHomeScreen(carContext: CarContext, private val session: GCMCarSession) : Screen(carContext) {
    override fun onGetTemplate(): Template {
        val list = ItemList.Builder()
            .addItem(Row.Builder().setTitle("Search").addText("Find a place in this town").setOnClickListener {
                screenManager.push(GCMSearchScreen(carContext, session))
            }.build())
            .addItem(Row.Builder().setTitle("Saved places").addText("Home and favorites from this phone").setOnClickListener {
                screenManager.push(GCMPlacesScreen(carContext, session))
            }.build())
            .addItem(Row.Builder().setTitle("Towns").addText("Pick a mapped region").setOnClickListener {
                screenManager.push(GCMRegionsScreen(carContext, session))
            }.build())
            .addItem(Row.Builder().setTitle("Test drive").addText("Simulate a trip for review").setOnClickListener {
                session.startTestDrive()
            }.build())
            .build()
        val content = ListTemplate.Builder()
            .setSingleList(list)
            .setHeader(Header.Builder().setTitle("Golf Cart Maps").setStartHeaderAction(Action.APP_ICON).build())
            .build()
        val mapStrip = ActionStrip.Builder()
            .addAction(Action.Builder(Action.PAN).build())
            .addAction(
                Action.Builder()
                    .setIcon(CarIcon.Builder(IconCompat.createWithResource(carContext, R.drawable.ic_recenter)).build())
                    .setOnClickListener {
                        session.renderer.follow = true
                        session.renderer.setCenter(session.lastLat, session.lastLon, keepFollow = true)
                    }
                    .build(),
            )
            .build()
        return MapWithContentTemplate.Builder()
            .setContentTemplate(content)
            .setMapController(MapController.Builder().setMapActionStrip(mapStrip).build())
            .setActionStrip(
                ActionStrip.Builder()
                    .addAction(Action.Builder().setTitle("Search").setOnClickListener {
                        screenManager.push(GCMSearchScreen(carContext, session))
                    }.build())
                    .build(),
            )
            .build()
    }
}
