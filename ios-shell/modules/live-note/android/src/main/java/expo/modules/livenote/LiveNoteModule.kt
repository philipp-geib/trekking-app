// Android: Mitteilung der Aufzeichnung (Vordergrund-Dienst von expo-location) mit Inhalt füllen – wie die Live-Aktivität am iPhone:
// Sportart, laufende Zeit (zählt Android selbst, setUsesChronometer), Strecke · Aufstieg · Abstieg, Figur bzw. Pfeil, Fortschritt.
// Gleiche ID + Kanal wie die Dienst-Mitteilung → ersetzt sie (bleibt Vordergrund-Mitteilung, verschwindet mit dem Dienst).
// Ohne laufenden Dienst (Tour aus, Mitteilungen verboten) passiert nichts. Ab Android 16 als „Live-Update“ angefragt
// (oben auf dem Sperrbildschirm + Chip in der Statusleiste); dafür nicht eingefärbt und ohne eigene Ansicht.
package expo.modules.livenote

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LiveNoteModule : Module() {
  private var imageName: String? = null
  private var image: Bitmap? = null

  override fun definition() = ModuleDefinition {
    Name("LiveNote")

    Function("show") { p: Map<String, Any?> ->
      try {
        show(p)
      } catch (e: Exception) {
        false
      }
    }
  }

  private fun show(p: Map<String, Any?>): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    val ctx = appContext.reactContext ?: return false
    val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return false
    val task = p["task"] as? String ?: return false
    // Kanal von expo-location: "<App>:<Aufgabe>"
    val fg = nm.activeNotifications.firstOrNull { it.notification.channelId?.endsWith(":$task") == true } ?: return false
    val old = fg.notification

    val b = Notification.Builder(ctx, old.channelId)
      .setSmallIcon(old.smallIcon)
      .setContentTitle(p["title"] as? String)
      .setContentText(p["text"] as? String)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setColor(TEAL)
      .setCategory(Notification.CATEGORY_PROGRESS)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
    old.contentIntent?.let { b.setContentIntent(it) }
    (p["sub"] as? String)?.let { b.setSubText(it) }

    val started = (p["startedAt"] as? Number)?.toLong()
    val paused = (p["pausedAt"] as? Number)?.toLong()
    if (started != null && paused == null) b.setWhen(started).setShowWhen(true).setUsesChronometer(true)
    else b.setShowWhen(false)

    (p["image"] as? String)?.let { name ->
      if (name != imageName) {
        val id = ctx.resources.getIdentifier(name, "drawable", ctx.packageName)
        image = if (id != 0) BitmapFactory.decodeResource(ctx.resources, id) else null
        imageName = name
      }
      image?.let { b.setLargeIcon(it) }
    }

    val progress = (p["progress"] as? Number)?.toDouble()
    if (Build.VERSION.SDK_INT >= 36) {
      if (progress != null) {
        b.setStyle(
          Notification.ProgressStyle()
            .setProgressSegments(listOf(Notification.ProgressStyle.Segment(1000).setColor(TEAL)))
            .setProgress((progress.coerceIn(0.0, 1.0) * 1000).toInt())
        )
      }
      b.setRequestPromotedOngoing(true)
      (p["chip"] as? String)?.let { b.setShortCriticalText(it) }
    } else if (progress != null) {
      b.setProgress(1000, (progress.coerceIn(0.0, 1.0) * 1000).toInt(), false)
    }

    nm.notify(fg.id, b.build())
    return true
  }

  companion object {
    private const val TEAL = 0xFF438482.toInt()
  }
}
