import ActivityKit
import ExpoModulesCore

// Live-Aktivitäten beenden, die expo-live-activity nicht mehr kennt (Nutzer 14.12.: Tour gespeichert, Sperrbildschirm zeigte weiter
// „Aufzeichnung läuft“). Die Kennung lebt nur im JS der Hülle – beendet iOS die App im Hintergrund, startet beim nächsten Öffnen eine
// zweite Aktivität und die alte bleibt stehen. ActivityKit findet Aktivitäten über den Namen des Typs → gleiche Felder wie in
// expo-live-activity (ios/LiveActivityAttributes.swift), sonst lassen sie sich nicht lesen.
struct LiveActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var title: String
    var subtitle: String?
    var timerEndDateInMilliseconds: Double?
    var progress: Double?
    var imageName: String?
    var dynamicIslandImageName: String?
  }

  var name: String
  var backgroundColor: String?
  var titleColor: String?
  var subtitleColor: String?
  var progressViewTint: String?
  var progressViewLabelColor: String?
  var deepLinkUrl: String?
  var timerType: DynamicIslandTimerType?
  var padding: Int?
  var paddingDetails: PaddingDetails?
  var imagePosition: String?
  var imageWidth: Int?
  var imageHeight: Int?
  var imageWidthPercent: Double?
  var imageHeightPercent: Double?
  var imageAlign: String?
  var contentFit: String?

  enum DynamicIslandTimerType: String, Codable {
    case circular
    case digital
  }

  struct PaddingDetails: Codable, Hashable {
    var top: Int?
    var bottom: Int?
    var left: Int?
    var right: Int?
    var vertical: Int?
    var horizontal: Int?
  }
}

public class LiveEndModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LiveEnd")

    /// Beendet alle Aktivitäten außer `keep` sofort (nil = alle); Ergebnis = Anzahl beendeter
    AsyncFunction("endAll") { (keep: String?, promise: Promise) in
      guard #available(iOS 16.2, *) else { return promise.resolve(0) }
      let old = Activity<LiveActivityAttributes>.activities.filter { $0.id != keep }
      Task {
        for activity in old {
          await activity.end(nil, dismissalPolicy: .immediate)
        }
        promise.resolve(old.count)
      }
    }
  }
}
