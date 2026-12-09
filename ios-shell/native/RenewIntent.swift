import AppIntents
import Foundation
import UserNotifications

// Kurzbefehle-Aktion „Erneuerung melden“: SideStore spielt beim Refresh nur ein neues Profil ins System, embedded.mobileprovision im
// Bundle bleibt alt → die App kennt den echten Ablauf nicht. Die tägliche Automation ruft nach „Refresh All Apps“ diese Aktion auf
// (läuft ohne Öffnen; schlägt der Refresh fehl, bricht der Kurzbefehl vorher ab). Merkt die Zeit in renewed.json (liest src/expiry.ts)
// und verschiebt die Ablauf-Mitteilungen auf 7 Tage ab jetzt – gleiche IDs und Texte wie planExpiryNotes.
@available(iOS 16.0, *)
struct RenewIntent: AppIntent {
  static let title: LocalizedStringResource = "Erneuerung melden"
  static let openAppWhenRun = false

  func perform() async throws -> some IntentResult {
    Renewal.mark()
    return .result()
  }
}

enum Renewal {
  static func mark() {
    let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    let now = Date()
    try? Data("{\"at\":\(Int64(now.timeIntervalSince1970 * 1000))}".utf8).write(to: docs.appendingPathComponent("renewed.json"))

    var on = true
    if let d = try? Data(contentsOf: docs.appendingPathComponent("expiry-notes.json")),
       let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any], o["on"] as? Bool == false { on = false }
    var en = false
    if let d = try? Data(contentsOf: docs.appendingPathComponent("lang.json")), let s = String(data: d, encoding: .utf8) {
      en = s.contains("\"en\"")
    }

    let center = UNUserNotificationCenter.current()
    center.removePendingNotificationRequests(withIdentifiers: ["expiry-day", "expiry-hour"])
    guard on else { return }
    let expiry = now.addingTimeInterval(7 * 86_400)
    let body = en
      ? "Not renewed yet? Tap “Refresh All” in SideStore – your data stays."
      : "Noch nicht erneuert? In SideStore „Refresh All“ antippen – deine Daten bleiben."
    let notes: [(String, String, TimeInterval)] = [
      ("day", en ? "TREKKING expires tomorrow" : "TREKKING läuft morgen ab", 86_400),
      ("hour", en ? "TREKKING expires in 1 hour" : "TREKKING läuft in 1 Stunde ab", 3_600),
    ]
    for (id, title, before) in notes {
      let content = UNMutableNotificationContent()
      content.title = title
      content.body = body
      content.sound = .default
      let trigger = UNTimeIntervalNotificationTrigger(timeInterval: expiry.timeIntervalSince(now) - before, repeats: false)
      center.add(UNNotificationRequest(identifier: "expiry-" + id, content: content, trigger: trigger))
    }
  }
}
