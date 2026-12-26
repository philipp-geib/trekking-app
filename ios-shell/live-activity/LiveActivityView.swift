// TREKKING: ersetzt die Datei aus expo-live-activity (plugins/withLiveActivityView.js).
// Sperrbildschirm: TREKKING (+ „Pausiert“; Auto-Pause ohne Wort, Nutzer 25.12.), unsere Figur + Bewegungszeit groß, darunter Tempo · Ø Tempo · Strecke (Nutzer 16.12.).
// Die Figur ist ein Bild je Phase – iOS erlaubt hier keine Animation, die Hülle schaltet bei jeder Aktualisierung eine Phase weiter.
// Mit geplanter Tour statt der großen Zeit der nächste Hinweis mit Pfeil (+ Figur rechts) + Fortschritt, darunter Zeit · Strecke · Noch.
// Hintergrund = in der App gewählte Farbe (Feld `c`), Figur/Icon weiß – keine Apple-Symbole (Nutzer 28.11.: MTB sah aus wie Rennrad).
// Die Zeit zählt iOS selbst weiter (Text(timerInterval:)) → keine Aktualisierung je Sekunde nötig (Akku).
// Daten: JSON im Untertitel (ios-shell/src/activity.ts), Pfeil = imageName, Fortschritt = progress.
import SwiftUI
import WidgetKit

/// Standard, falls die App keine Farbe mitschickt (Farbe = Design-Einstellung der App, Feld `c`)
let trekTeal = Color(hex: "#438482")

private struct TrekPayload: Decodable {
  /// Sportart (Schlüssel wie in app/src/lib/sport.ts) und Name in der App-Sprache
  let s: String?
  let l: String?
  /// Start der Aufzeichnung und ggf. Pause (ms seit 1970)
  let t: Double?
  let z: Double?
  /// Ende der Uhr (ms): im Stand schläft die App und kann die Auto-Pause nicht melden – iOS hält die Uhr hier selbst an (Nutzer 26.12.)
  let e: Double?
  /// Werte unten: [Wert, Beschriftung]
  let v: [[String]]?
  /// Beschriftung der Zeit in der Werte-Zeile (nur mit Tour) und Text „Pausiert“
  let tl: String?
  let pz: String?
  /// Bild der Figur (Phase der Animation, assets/liveActivity/fig-*.png) und Icon der Sportart (ico-*.png)
  let fg: String?
  let ic: String?
  /// gewählte App-Farbe (#rrggbb)
  let c: String?
}

struct TrekCell {
  let value: String
  let label: String
  let timer: Bool
}

struct TrekInfo {
  var sport = ""
  var label = ""
  var start: Date?
  var pausedAt: Date?
  var until: Date?
  var cells: [TrekCell] = []
  var pausedText = "Pausiert"
  var figure: String?
  var icon: String?
  var color = trekTeal
  let navigating: Bool

  init(_ state: LiveActivityAttributes.ContentState) {
    navigating = state.imageName != nil
    guard let data = state.subtitle?.data(using: .utf8), let p = try? JSONDecoder().decode(TrekPayload.self, from: data) else {
      label = state.title
      return
    }
    sport = p.s ?? ""
    label = p.l ?? state.title
    start = p.t.map { Date(timeIntervalSince1970: $0 / 1000) }
    pausedAt = p.z.map { Date(timeIntervalSince1970: $0 / 1000) }
    until = p.e.map { Date(timeIntervalSince1970: $0 / 1000) }
    if let pz = p.pz { pausedText = pz }
    figure = p.fg
    icon = p.ic
    if let c = p.c { color = Color(hex: c) }
    if let tl = p.tl { cells.append(TrekCell(value: "", label: tl, timer: true)) }
    for pair in p.v ?? [] where pair.count == 2 {
      cells.append(TrekCell(value: pair[0], label: pair[1], timer: false))
    }
  }
}

/// Laufende Zeit (Hülle schickt als Start „letzter Punkt − Bewegungszeit“ → zeigt Bewegungszeit); pausiert/Auto-Pause = stehen geblieben
struct TrekTimer: View {
  let info: TrekInfo

  var body: some View {
    if let start = info.start, let paused = info.pausedAt {
      Text(Self.format(paused.timeIntervalSince(start)))
    } else if let start = info.start {
      Text(timerInterval: start ... max(start, info.until ?? start.addingTimeInterval(7 * 24 * 3600)), countsDown: false)
    } else {
      Text("–")
    }
  }

  static func format(_ seconds: TimeInterval) -> String {
    let s = max(0, Int(seconds))
    return String(format: "%d:%02d:%02d", s / 3600, (s / 60) % 60, s % 60)
  }
}

/// Icon der Sportart (Standbild unserer Figur, wie in der App) – als Vorlage eingefärbt
struct TrekIcon: View {
  let info: TrekInfo
  let size: CGFloat
  var tint: Color = .white

  var body: some View {
    if let ic = info.icon {
      Image(ic).renderingMode(.template).resizable().scaledToFit()
        .foregroundStyle(tint)
        .frame(width: size, height: size)
    }
  }
}

/// Weißer Kreis mit dem Icon in der App-Farbe + Name der Sportart
struct TrekSportBadge: View {
  let info: TrekInfo
  let size: CGFloat

  var body: some View {
    HStack(spacing: 8) {
      ZStack {
        Circle().fill(Color.white)
        TrekIcon(info: info, size: size + 3, tint: info.color)
      }
      .frame(width: size + 11, height: size + 11)
      Text(info.label)
        .font(.system(size: size + 2, weight: .semibold))
        .foregroundStyle(.white)
        .lineLimit(1)
    }
  }
}

/// Schriftzug wie in der App: TREK normal, KING fett
private struct TrekBrand: View {
  var body: some View {
    (Text("TREK").font(.system(size: 13, weight: .regular)) + Text("KING").font(.system(size: 13, weight: .black)))
      .tracking(0.6)
      .foregroundStyle(.white.opacity(0.85))
  }
}

/// Figur der Sportart wie in der Navigation, frei auf der Farbe (Nutzer 16.12.: ohne Kasten)
struct TrekFigure: View {
  let name: String
  let width: CGFloat

  var body: some View {
    Image(name)
      .resizable()
      .scaledToFit()
      .frame(width: width, height: width * 46 / 56)
  }
}

struct TrekGuideRow: View {
  let state: LiveActivityAttributes.ContentState
  let info: TrekInfo
  let imageSize: CGFloat
  let font: Font

  var body: some View {
    HStack(spacing: 10) {
      if let img = state.imageName {
        resizableImage(imageName: img).frame(width: imageSize, height: imageSize)
      }
      Text(state.title)
        .font(font)
        .foregroundStyle(.white)
        .lineLimit(2)
        .minimumScaleFactor(0.8)
    }
  }
}

struct TrekStatsRow: View {
  let info: TrekInfo
  let valueSize: CGFloat

  var body: some View {
    HStack(spacing: 0) {
      ForEach(0 ..< info.cells.count, id: \.self) { i in
        if i > 0 {
          Rectangle().fill(Color.white.opacity(0.3)).frame(width: 1, height: 24)
        }
        VStack(spacing: 2) {
          Group {
            if info.cells[i].timer {
              TrekTimer(info: info)
            } else {
              Text(info.cells[i].value)
            }
          }
          .font(.system(size: valueSize, weight: .semibold).monospacedDigit())
          .foregroundStyle(.white)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
          .multilineTextAlignment(.center)
          Text(info.cells[i].label)
            .font(.system(size: 12))
            .foregroundStyle(.white.opacity(0.75))
            .lineLimit(1)
        }
        .frame(maxWidth: .infinity)
      }
    }
  }
}

struct LiveActivityView: View {
  let contentState: LiveActivityAttributes.ContentState
  let attributes: LiveActivityAttributes

  var body: some View {
    let info = TrekInfo(contentState)
    VStack(alignment: .leading, spacing: 8) {
      // Kopf (Nutzer 16.12.): nur TREKKING, ohne Sportart (die zeigt die Figur); von Hand pausiert rechts als Kapsel
      HStack(spacing: 8) {
        TrekBrand()
        Spacer(minLength: 8)
        if info.pausedAt != nil, !info.pausedText.isEmpty {
          Text(info.pausedText)
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(info.color)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(Capsule().fill(Color.white))
        }
      }
      if info.navigating {
        // Hinweis links, rechts dieselbe Figur wie ohne Tour
        HStack(spacing: 10) {
          TrekGuideRow(state: contentState, info: info, imageSize: 32, font: .system(size: 18, weight: .semibold))
          Spacer(minLength: 0)
          if let fg = info.figure {
            TrekFigure(name: fg, width: 52)
          }
        }
        if let p = contentState.progress {
          ProgressView(value: min(max(p, 0), 1)).tint(.white)
        }
      } else {
        HStack(spacing: 12) {
          if let fg = info.figure {
            TrekFigure(name: fg, width: 64)
          }
          TrekTimer(info: info)
            .font(.system(size: 40, weight: .semibold, design: .rounded).monospacedDigit())
            .foregroundStyle(.white)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
        }
      }
      TrekStatsRow(info: info, valueSize: 19)
    }
    .padding(EdgeInsets(top: 12, leading: 16, bottom: 12, trailing: 16))
  }
}
