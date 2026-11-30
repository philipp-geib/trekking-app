import ExpoModulesCore
import UIKit
import WebKit

// iOS 26 legt über den Inhalt der WebView unter der Statusleiste (und unten) einen Schleier („scroll edge effect“).
// Die Seite zeichnet ihre Knöpfe selbst unter den Rand – der Schleier lag als heller Streifen über Karte und Kamerabild (Nutzer 30.11.).
public class EdgeEffectModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EdgeEffect")

    // Schleier aller WebViews aus; Rückgabe = Anzahl gefundener WebViews
    AsyncFunction("hide") { () -> Int in
      var n = 0
      for scene in UIApplication.shared.connectedScenes {
        guard let ws = scene as? UIWindowScene else { continue }
        for w in ws.windows { n += EdgeEffectModule.walk(w) }
      }
      return n
    }.runOnQueue(.main)
  }

  static func walk(_ v: UIView) -> Int {
    var n = 0
    if let web = v as? WKWebView {
      #if compiler(>=6.2)
      if #available(iOS 26.0, *) {
        web.scrollView.topEdgeEffect.isHidden = true
        web.scrollView.bottomEdgeEffect.isHidden = true
      }
      #endif
      n += 1
    }
    for s in v.subviews { n += walk(s) }
    return n
  }
}
