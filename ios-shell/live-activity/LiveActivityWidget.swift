// TREKKING: ersetzt die Datei aus expo-live-activity (plugins/withLiveActivityView.js).
// LiveActivityAttributes muss Feld für Feld gleich bleiben wie in expo-live-activity/ios/LiveActivityAttributes.swift (App-Seite).
import ActivityKit
import SwiftUI
import WidgetKit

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

struct LiveActivityWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: LiveActivityAttributes.self) { context in
      LiveActivityView(contentState: context.state, attributes: context.attributes)
        .activityBackgroundTint(context.attributes.backgroundColor.map { Color(hex: $0) })
        .activitySystemActionForegroundColor(Color.white)
        .applyWidgetURL(from: context.attributes.deepLinkUrl)
    } dynamicIsland: { context in
      let info = TrekInfo(context.state)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Group {
            if let fg = info.figure, !info.navigating {
              TrekFigure(name: fg, width: 56)
            } else {
              TrekSportBadge(info: info, size: 15)
            }
          }
            .padding(.leading, 4)
            .applyWidgetURL(from: context.attributes.deepLinkUrl)
        }
        DynamicIslandExpandedRegion(.trailing) {
          TrekTimer(info: info)
            .font(.system(size: 17, weight: .semibold).monospacedDigit())
            .foregroundStyle(.white)
            .frame(maxWidth: 90, alignment: .trailing)
            .padding(.trailing, 4)
            .applyWidgetURL(from: context.attributes.deepLinkUrl)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 8) {
            if info.navigating {
              TrekGuideRow(state: context.state, info: info, imageSize: 28, font: .system(size: 16, weight: .semibold))
            }
            TrekStatsRow(info: info, valueSize: 17)
          }
          .padding(.horizontal, 4)
          .applyWidgetURL(from: context.attributes.deepLinkUrl)
        }
      } compactLeading: {
        if let img = context.state.imageName {
          resizableImage(imageName: img).frame(maxWidth: 22, maxHeight: 22)
        } else {
          Image(systemName: info.symbol).foregroundStyle(trekLight)
        }
      } compactTrailing: {
        TrekTimer(info: info)
          .font(.system(size: 14, weight: .semibold).monospacedDigit())
          .foregroundStyle(.white)
          .frame(maxWidth: 58)
          .multilineTextAlignment(.trailing)
      } minimal: {
        Image(systemName: info.symbol).foregroundStyle(trekLight)
      }
    }
  }
}
