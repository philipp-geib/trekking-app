// Android: Mitteilung der Aufzeichnung (Vordergrund-Dienst von expo-location) mit Inhalt füllen – wie die Live-Aktivität am iPhone:
// Sportart, laufende Zeit (zählt Android selbst, setUsesChronometer), Strecke · Aufstieg · Abstieg, Figur bzw. Pfeil, Fortschritt.
// Gleiche ID + Kanal wie die Dienst-Mitteilung → ersetzt sie (bleibt Vordergrund-Mitteilung, verschwindet mit dem Dienst).
// Ohne laufenden Dienst (Tour aus, Mitteilungen verboten) passiert nichts. Ab Android 16 als „Live-Update“ angefragt
// (oben auf dem Sperrbildschirm + Chip in der Statusleiste); dafür nicht eingefärbt und ohne eigene Ansicht.
// Farbe = in der App gewählte Farbe (Design): Kachel hinter Figur/Pfeil, Akzent, Fortschritt.
package expo.modules.livenote

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LiveNoteModule : Module() {
  private var imageKey: String? = null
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

    val color = try {
      Color.parseColor(p["color"] as? String ?: "#438482")
    } catch (e: IllegalArgumentException) {
      TEAL
    }

    val b = Notification.Builder(ctx, old.channelId)
      .setSmallIcon(old.smallIcon)
      .setContentTitle(p["title"] as? String)
      .setContentText(p["text"] as? String)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setColor(color)
      .setCategory(Notification.CATEGORY_PROGRESS)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
    old.contentIntent?.let { b.setContentIntent(it) }
    (p["sub"] as? String)?.let { b.setSubText(it) }

    val started = (p["startedAt"] as? Number)?.toLong()
    val paused = (p["pausedAt"] as? Number)?.toLong()
    if (started != null && paused == null) b.setWhen(started).setShowWhen(true).setUsesChronometer(true)
    else b.setShowWhen(false)

    (p["image"] as? String)?.let { name ->
      val key = "$name:$color"
      if (key != imageKey) {
        val id = ctx.resources.getIdentifier(name, "drawable", ctx.packageName)
        image = if (id != 0) tile(BitmapFactory.decodeResource(ctx.resources, id), color, name.startsWith("fig_")) else null
        imageKey = key
      }
      image?.let { b.setLargeIcon(it) }
    }

    val progress = (p["progress"] as? Number)?.toDouble()
    if (Build.VERSION.SDK_INT >= 36) {
      if (progress != null) {
        b.setStyle(
          Notification.ProgressStyle()
            .setProgressSegments(listOf(Notification.ProgressStyle.Segment(1000).setColor(color)))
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

  /** Weiße Figur bzw. Pfeil auf runder Kachel in der App-Farbe (Figur fast randvoll mit Szene, Pfeil mit Luft) */
  private fun tile(src: Bitmap, color: Int, figure: Boolean): Bitmap {
    val size = 192f
    val out = Bitmap.createBitmap(size.toInt(), size.toInt(), Bitmap.Config.ARGB_8888)
    val c = Canvas(out)
    val shape = Path().apply { addRoundRect(RectF(0f, 0f, size, size), 44f, 44f, Path.Direction.CW) }
    c.clipPath(shape)
    c.drawColor(color)
    val box = if (figure) 172f else 112f
    val scale = box / maxOf(src.width, src.height)
    val w = src.width * scale
    val h = src.height * scale
    val left = (size - w) / 2
    val top = (size - h) / 2 + if (figure) 6f else 0f
    c.drawBitmap(src, null, RectF(left, top, left + w, top + h), Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
    return out
  }

  companion object {
    private const val TEAL = 0xFF438482.toInt()
  }
}
