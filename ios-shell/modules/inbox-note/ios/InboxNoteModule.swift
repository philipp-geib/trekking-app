import ExpoModulesCore
import UIKit
import UserNotifications

// Mitteilungen der Seite (Nachricht, Einladung, Anfrage …) + Zahl am App-Symbol. Nur lokale Mitteilungen (UNUserNotificationCenter),
// keine Push-Berechtigung nötig – geht mit kostenloser Apple-ID. Antippen öffnet trekking://open?to=<url> (App.tsx → Seite).
private let prefix = "inbox-"

private final class TapDelegate: NSObject, UNUserNotificationCenterDelegate {
  // App offen: trotzdem oben zeigen (wie die Web-App über den Service Worker)
  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                              withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
    if #available(iOS 14.0, *) { done([.banner, .list, .sound]) } else { done([.alert, .sound]) }
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                              withCompletionHandler done: @escaping () -> Void) {
    if let to = response.notification.request.content.userInfo["url"] as? String,
       let q = to.addingPercentEncoding(withAllowedCharacters: .alphanumerics),
       let url = URL(string: "trekking://open?to=" + q) {
      DispatchQueue.main.async { UIApplication.shared.open(url) }
    }
    done()
  }
}

public class InboxNoteModule: Module {
  private static let tap = TapDelegate()

  public func definition() -> ModuleDefinition {
    Name("InboxNote")

    OnCreate {
      UNUserNotificationCenter.current().delegate = InboxNoteModule.tap
    }

    AsyncFunction("show") { (id: String, title: String, body: String, url: String, promise: Promise) in
      self.allowed { ok in
        guard ok else { return promise.resolve(false) }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.threadIdentifier = "inbox"
        content.userInfo = ["url": url]
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: prefix + id, content: content, trigger: nil))
        promise.resolve(true)
      }
    }

    AsyncFunction("badge") { (n: Int, promise: Promise) in
      let center = UNUserNotificationCenter.current()
      // alles gelesen: auch die Mitteilungen aus der Liste nehmen
      if n == 0 {
        center.getDeliveredNotifications { list in
          center.removeDeliveredNotifications(withIdentifiers: list.map(\.request.identifier).filter { $0.hasPrefix(prefix) })
        }
      }
      // nicht fragen, nur um die Zahl zu löschen
      let set = {
        if #available(iOS 16.0, *) {
          center.setBadgeCount(n) { _ in promise.resolve(true) }
        } else {
          DispatchQueue.main.async {
            UIApplication.shared.applicationIconBadgeNumber = n
            promise.resolve(true)
          }
        }
      }
      if n == 0 { return set() }
      self.allowed { ok in ok ? set() : promise.resolve(false) }
    }
  }

  /** Erlaubnis samt Zahl am Symbol (fragt nur beim ersten Mal; war schon ohne Zahl erlaubt: Einstellungen → TREKKING → Mitteilungen → Kennzeichen) */
  private func allowed(_ then: @escaping (Bool) -> Void) {
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in then(granted) }
  }
}
