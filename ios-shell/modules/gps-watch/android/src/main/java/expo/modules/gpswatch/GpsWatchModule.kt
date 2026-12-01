// Android: meldet sofort, wenn die Ortung am Handy aus- bzw. wieder eingeschaltet wird (auch bei gesperrtem Bildschirm, solange
// die Aufzeichnung läuft) – expo-location sagt dazu nichts, die Aufzeichnung blieb still stehen (Nutzer 1.12.).
package expo.modules.gpswatch

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.location.LocationManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GpsWatchModule : Module() {
  private var receiver: BroadcastReceiver? = null

  private val context: Context?
    get() = appContext.reactContext?.applicationContext

  private fun enabled(ctx: Context): Boolean {
    val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return true
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) lm.isLocationEnabled
    else lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
  }

  private fun stop() {
    val r = receiver ?: return
    receiver = null
    try {
      context?.unregisterReceiver(r)
    } catch (_: Exception) {
    }
  }

  override fun definition() = ModuleDefinition {
    Name("GpsWatch")
    Events("onChange")

    Function("isOn") {
      val ctx = context ?: return@Function true
      enabled(ctx)
    }

    Function("start") {
      if (receiver != null) return@Function
      val ctx = context ?: return@Function
      var last = enabled(ctx)
      val r = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
          val on = enabled(c)
          if (on == last) return
          last = on
          sendEvent("onChange", mapOf("on" to on))
        }
      }
      val filter = IntentFilter().apply {
        addAction(LocationManager.PROVIDERS_CHANGED_ACTION)
        addAction(LocationManager.MODE_CHANGED_ACTION)
      }
      // System-Broadcasts kommen auch bei NOT_EXPORTED an (ab Android 14 muss ein Flag angegeben werden)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ctx.registerReceiver(r, filter, Context.RECEIVER_NOT_EXPORTED)
      else ctx.registerReceiver(r, filter)
      receiver = r
    }

    Function("stop") { stop() }

    OnDestroy { stop() }
  }
}
