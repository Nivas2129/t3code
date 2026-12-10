import SwiftUI

enum Route: Hashable { case usage }

extension AgentUsage {
  /// Session is mint and weekly amber, so the same ring means the same thing for every agent.
  /// A second window of a kind (Claude's model-specific weekly) is violet; one near its limit is rose.
  func color(at index: Int) -> Color {
    let window = windows[index]
    if window.used >= 0.9 { return Theme.rose }
    if windows.prefix(index).contains(where: { $0.kind == window.kind }) { return Theme.violet }
    return window.kind == "session" ? Theme.mint : window.kind == "weekly" ? Theme.amber : Theme.violet
  }
}

struct Ring: View {
  let progress: Double
  let color: Color
  let width: CGFloat

  var body: some View {
    ZStack {
      Circle().stroke(color.opacity(0.22), lineWidth: width)
      Circle()
        .trim(from: 0, to: max(progress, 0.002))
        .stroke(
          AngularGradient(colors: [color.opacity(0.75), color], center: .center, startAngle: .zero, endAngle: .degrees(360 * max(progress, 0.01))),
          style: StrokeStyle(lineWidth: width, lineCap: .round)
        )
        .rotationEffect(.degrees(-90))
        .shadow(color: color.opacity(0.5), radius: progress > 0 ? width / 3 : 0)
    }
  }
}

struct RingStack: View {
  let agent: AgentUsage
  let size: CGFloat
  let width: CGFloat

  var body: some View {
    ZStack {
      ForEach(Array(agent.windows.prefix(3).enumerated()), id: \.element.id) { index, window in
        Ring(progress: window.used, color: agent.color(at: index), width: width)
          .padding(CGFloat(index) * (width + 2) + width / 2)
      }
    }
    .frame(width: size, height: size)
  }
}

/// Compact row of rings for the top of the thread list.
struct UsageStrip: View {
  let usage: [AgentUsage]

  var body: some View {
    HStack(spacing: 10) {
      ForEach(usage.prefix(3)) { agent in
        VStack(spacing: 3) {
          RingStack(agent: agent, size: 34, width: 4)
          Text(agent.name).font(.system(size: 10, weight: .semibold, design: .rounded)).foregroundStyle(.secondary).lineLimit(1)
        }
      }
      Spacer(minLength: 0)
      Image(systemName: "chevron.right").font(.caption2.weight(.bold)).foregroundStyle(.tertiary)
    }
    .padding(.vertical, 4)
  }
}

struct UsageView: View {
  let server: Server
  @State var usage: [AgentUsage]

  var body: some View {
    ScrollView {
      VStack(spacing: 10) {
        if usage.isEmpty {
          ContentUnavailableView("No limits yet", systemImage: "gauge.with.dots.needle.0percent",
                                 description: Text("Usage shows up once your computer has checked your agents' plans."))
        }
        ForEach(usage) { AgentCard(agent: $0) }
      }
    }
    .navigationTitle("Usage")
    .containerBackground(Theme.glow(Theme.violet), for: .navigation)
    .task { if let fresh = try? await server.usage() { withAnimation(.smooth(duration: 0.8)) { usage = fresh } } }
  }
}

private struct AgentCard: View {
  let agent: AgentUsage

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 12) {
        RingStack(agent: agent, size: 62, width: 8)
        VStack(alignment: .leading, spacing: 4) {
          Text(agent.name).font(.system(.headline, design: .rounded))
          ForEach(Array(agent.windows.prefix(3).enumerated()), id: \.element.id) { index, window in
            HStack(spacing: 4) {
              Circle().fill(agent.color(at: index)).frame(width: 6, height: 6)
              Text(window.label).lineLimit(1)
              Spacer(minLength: 2)
              Text(window.used, format: .percent.precision(.fractionLength(0))).fontWeight(.bold).monospacedDigit()
            }
            .font(.system(size: 12, design: .rounded))
          }
        }
      }
      if let reset = agent.windows.compactMap(\.resetsAt).min() {
        Label {
          Text("Next reset \(reset, format: .relative(presentation: .named, unitsStyle: .abbreviated))")
        } icon: {
          Image(systemName: "arrow.clockwise")
        }
        .font(.system(size: 11, design: .rounded)).foregroundStyle(.secondary)
      }
    }
    .padding(12)
    .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(.white.opacity(0.08)))
  }
}

extension View {
  /// Double-tap (Series 9+, Ultra 2) presses this control. It opens a thread, never approves one.
  @ViewBuilder func doubleTapTarget(_ enabled: Bool) -> some View {
    if #available(watchOS 11, *), enabled { handGestureShortcut(.primaryAction) } else { self }
  }
}
