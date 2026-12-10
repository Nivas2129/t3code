import SwiftUI

/// Second page: how much of each agent's plan is left, one donut per agent.
struct UsagePage: View {
  let server: Server
  @State private var usage: [AgentUsage]?
  @Environment(\.scenePhase) private var phase

  var body: some View {
    ScrollView {
      VStack(spacing: 12) {
        Text("Fuel left").font(Theme.rounded(.headline, .bold))
        if usage == nil {
          ProgressView()
        } else if usage?.isEmpty == true {
          Blob(mood: .sleepy, color: Theme.lavender, size: 46)
          Text("No limits to show yet").font(Theme.rounded(.caption2, .regular)).foregroundStyle(.secondary)
        }
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 14) {
          ForEach(usage ?? []) { Donut(agent: $0) }
        }
      }
    }
    .containerBackground(Theme.glow(Theme.lavender), for: .tabView)
    // Limits move slowly and getConfig is ~200 KB, so fetch at most once a minute.
    .task(id: phase) {
      while phase == .active, !Task.isCancelled {
        let fresh = (try? await server.usage()) ?? usage ?? []
        withAnimation(.smooth(duration: 0.8)) { usage = fresh }
        try? await Task.sleep(for: .seconds(60))
      }
    }
  }
}

/// The agent's tightest limit as a ring of what is left.
struct Donut: View {
  let agent: AgentUsage

  var body: some View {
    if let tightest = agent.windows.max(by: { $0.used < $1.used }) {
      let left = 1 - tightest.used
      let color = left > 0.5 ? Theme.mint : left > 0.2 ? Theme.peach : Theme.pink
      VStack(spacing: 4) {
        ZStack {
          Ring(progress: left, color: color, width: 9)
          VStack(spacing: -2) {
            Text(left, format: .percent.precision(.fractionLength(0)))
              .font(.system(size: 16, weight: .heavy, design: .rounded))
            Text("left").font(.system(size: 9, weight: .semibold, design: .rounded)).foregroundStyle(.secondary)
          }
        }
        .frame(width: 62, height: 62)
        Text(agent.name).font(Theme.rounded(.caption2, .bold)).lineLimit(1)
        if let reset = tightest.resetsAt {
          Text("refills \(reset, format: .relative(presentation: .named, unitsStyle: .narrow))")
            .font(.system(size: 10, design: .rounded)).foregroundStyle(.tertiary).lineLimit(1)
        }
      }
    }
  }
}

struct Ring: View {
  let progress: Double
  let color: Color
  let width: CGFloat

  var body: some View {
    ZStack {
      Circle().stroke(color.opacity(0.2), lineWidth: width)
      Circle()
        .trim(from: 0, to: max(progress, 0.002))
        .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round))
        .rotationEffect(.degrees(-90))
        .shadow(color: color.opacity(0.5), radius: width / 3)
    }
  }
}
