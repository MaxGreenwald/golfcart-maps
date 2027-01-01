package com.matchimus.golfcartmaps.car

import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.ActionStrip
import androidx.car.app.model.CarColor
import androidx.car.app.model.DateTimeWithZone
import androidx.car.app.model.Distance
import androidx.car.app.model.Template
import androidx.car.app.navigation.model.MapController
import androidx.car.app.navigation.model.MapWithContentTemplate
import androidx.car.app.navigation.model.NavigationTemplate
import androidx.car.app.navigation.model.RoutingInfo
import androidx.car.app.navigation.model.TravelEstimate
import java.util.TimeZone
import java.util.concurrent.TimeUnit

class GCMNavScreen(carContext: CarContext, private val session: GCMCarSession) : Screen(carContext) {
    override fun onGetTemplate(): Template {
        return GCMCarTemplates.safe(
            carContext,
            needsMapWithContent = false,
            preferred = { buildNavigation() },
            fallback = {
                GCMCarTemplates.navigationFallback(
                    ActionStrip.Builder().addAction(Action.Builder().setTitle("End").setOnClickListener {
                        session.endGuidance()
                        screenManager.popToRoot()
                    }.build()).build(),
                )
            },
        )
    }

    private fun buildNavigation(): Template {
        val plan = session.plan
        val nav = session.lastFix
        val builder = NavigationTemplate.Builder()
            .setBackgroundColor(GCMMapPalette.navigationCardColor())
            .setActionStrip(
                ActionStrip.Builder()
                    .addAction(Action.Builder().setTitle("End").setOnClickListener {
                        session.endGuidance()
                        screenManager.popToRoot()
                    }.build())
                    .addAction(Action.Builder().setTitle(if (session.voice?.muted == true) "Unmute" else "Mute").setOnClickListener {
                        session.voice?.let { it.muted = !it.muted }
                        invalidate()
                    }.build())
                    .build(),
            )
            .setMapActionStrip(
                ActionStrip.Builder().addAction(Action.Builder(Action.PAN).build()).build(),
            )
        if (plan != null && plan.maneuvers.isNotEmpty()) {
            val idx = (nav?.idx ?: 0).coerceIn(0, plan.maneuvers.size - 1)
            val cur = plan.maneuvers[idx]
            val step = GCMStepMap.step(cur, GCMStepMap.icon(carContext, cur.type))
            val meters = (nav?.toNext ?: cur.toMeters).toDouble().coerceAtLeast(0.0)
            val routing = RoutingInfo.Builder()
                .setCurrentStep(step, Distance.create(meters, Distance.UNIT_METERS))
            if (idx + 1 < plan.maneuvers.size) {
                val nxt = plan.maneuvers[idx + 1]
                routing.setNextStep(GCMStepMap.step(nxt, GCMStepMap.icon(carContext, nxt.type)))
            }
            builder.setNavigationInfo(routing.build())
            val remain = (nav?.remaining ?: plan.meters.toInt()).toDouble().coerceAtLeast(0.0)
            val eta = System.currentTimeMillis() + TimeUnit.MINUTES.toMillis(plan.minutes.toLong().coerceAtLeast(1))
            builder.setDestinationTravelEstimate(
                TravelEstimate.Builder(Distance.create(remain, Distance.UNIT_METERS), DateTimeWithZone.create(eta, TimeZone.getDefault()))
                    .setRemainingTimeSeconds((((nav?.remaining ?: plan.meters.toInt()) / 8.0).toLong()).coerceAtLeast(30))
                    .build(),
            )
        }
        return builder.build()
    }
}

class GCMPreviewScreen(carContext: CarContext, private val session: GCMCarSession) : Screen(carContext) {
    override fun onGetTemplate(): Template {
        return GCMCarTemplates.safe(
            carContext,
            needsMapWithContent = true,
            preferred = { buildMapPreview() },
            fallback = { buildListPreview() },
        )
    }

    private fun previewRows(): androidx.car.app.model.ItemList {
        val plan = session.plan
        val dest = session.dest
        val title = dest?.name ?: "Route"
        val detail = when {
            plan == null -> "Planning a legal route"
            !plan.ok -> plan.reason ?: "No legal route"
            else -> String.format("%.1f mi, about %.0f min", plan.miles, plan.minutes)
        }
        val list = androidx.car.app.model.ItemList.Builder()
            .addItem(
                androidx.car.app.model.Row.Builder()
                    .setTitle(title)
                    .addText(detail)
                    .build(),
            )
            .addItem(
                androidx.car.app.model.Row.Builder()
                    .setTitle("Test drive")
                    .addText("Simulate this route on the car display")
                    .setOnClickListener { session.startTestDrive() }
                    .build(),
            )
            .build()
        return list
    }

    private fun previewContent(): androidx.car.app.model.ListTemplate {
        return androidx.car.app.model.ListTemplate.Builder()
            .setSingleList(previewRows())
            .setHeader(
                androidx.car.app.model.Header.Builder()
                    .setTitle("Route preview")
                    .setStartHeaderAction(Action.BACK)
                    .build(),
            )
            .build()
    }

    /** Older hosts (Car API below 7) get the route preview as a plain list with a Go row. */
    private fun buildListPreview(): Template {
        val plan = session.plan
        val list = androidx.car.app.model.ItemList.Builder()
        previewRows().items.forEach { list.addItem(it) }
        if (plan?.ok == true) {
            list.addItem(
                androidx.car.app.model.Row.Builder()
                    .setTitle("Go")
                    .addText("Start turn-by-turn guidance")
                    .setOnClickListener { session.startGuidance() }
                    .build(),
            )
        }
        return androidx.car.app.model.ListTemplate.Builder()
            .setSingleList(list.build())
            .setHeader(
                androidx.car.app.model.Header.Builder()
                    .setTitle("Route preview")
                    .setStartHeaderAction(Action.BACK)
                    .build(),
            )
            .build()
    }

    private fun buildMapPreview(): Template {
        val plan = session.plan
        val content = previewContent()
        val go = Action.Builder()
            .setTitle("Go")
            .setOnClickListener { if (plan?.ok == true) session.startGuidance() }
            .build()
        return MapWithContentTemplate.Builder()
            .setContentTemplate(content)
            .setActionStrip(ActionStrip.Builder().addAction(go).build())
            .setMapController(androidx.car.app.navigation.model.MapController.Builder().setMapActionStrip(ActionStrip.Builder().addAction(Action.Builder(Action.PAN).build()).build()).build())
            .build()
    }
}
