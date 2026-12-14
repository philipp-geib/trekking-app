// Android: Mitteilungen der Seite (Nachricht, Einladung zur Tour, Freundschaftsanfrage …) als echte Mitteilung. Eine Zahl am Symbol
// gibt es auf Android nur über offene Mitteilungen: der Launcher zeigt Punkt bzw. Zahl (setNumber = ungelesene, Kanal mit Badge).
// Alles gelesen (badge 0) → Mitteilungen weg, damit auch der Punkt verschwindet. Antippen öffnet trekking://open?to=<url>.
package expo.modules.inboxnote

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class InboxNoteModule : Module() {
  private var unread = 0

  override fun definition() = ModuleDefinition {
    Name("InboxNote")

    AsyncFunction("show") { id: String, title: String, body: String, url: String ->
      try {
        show(id, title, body, url)
      } catch (e: Exception) {
        false
      }
    }

    AsyncFunction("badge") { n: Int ->
      try {
        badge(n)
      } catch (e: Exception) {
        false
      }
    }
  }

  private fun manager(): NotificationManager? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
    val ctx = appContext.reactContext ?: return null
    val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return null
    if (nm.getNotificationChannel(CHANNEL) == null) {
      val de = ctx.resources.configuration.locales[0].language == "de"
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL, if (de) "Nachrichten und Einladungen" else "Messages and invitations", NotificationManager.IMPORTANCE_DEFAULT)
          .apply { setShowBadge(true) }
      )
    }
    return nm
  }

  private fun show(id: String, title: String, body: String, url: String): Boolean {
    val ctx = appContext.reactContext ?: return false
    val nm = manager() ?: return false
    if (!nm.areNotificationsEnabled()) return false
    val open = Intent(Intent.ACTION_VIEW, Uri.parse("trekking://open?to=" + Uri.encode(url))).setPackage(ctx.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val tap = PendingIntent.getActivity(ctx, id.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val b = Notification.Builder(ctx, CHANNEL)
      .setSmallIcon(R.drawable.inbox_note_icon)
      .setContentTitle(title)
      .setContentText(body.ifEmpty { null })
      .setColor(TEAL)
      .setAutoCancel(true)
      .setContentIntent(tap)
      .setCategory(Notification.CATEGORY_SOCIAL)
      .setNumber(maxOf(unread, 1))
    if (body.isNotEmpty()) b.setStyle(Notification.BigTextStyle().bigText(body))
    nm.notify(TAG + id, 1, b.build())
    return true
  }

  private fun badge(n: Int): Boolean {
    unread = n
    val nm = manager() ?: return false
    if (n == 0) nm.activeNotifications.filter { it.tag?.startsWith(TAG) == true }.forEach { nm.cancel(it.tag, it.id) }
    return true
  }

  companion object {
    private const val CHANNEL = "inbox"
    private const val TAG = "inbox-"
    private const val TEAL = 0xFF438482.toInt()
  }
}
