package net.timehex.app

import android.app.Application
import android.content.Context
import kotlinx.coroutines.launch
import net.timehex.app.notify.BackgroundScope
import net.timehex.app.widget.WidgetPreviews

class TimeHexApplication : Application() {
    lateinit var graph: AppGraph
        private set

    override fun onCreate() {
        super.onCreate()
        graph = AppGraph(this)
        graph.network.start()
        graph.surfaces.createChannels()
        BackgroundScope.launch { WidgetPreviews.publish(this@TimeHexApplication) }
    }
}

val Context.graph: AppGraph get() = (applicationContext as TimeHexApplication).graph
