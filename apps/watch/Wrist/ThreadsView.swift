import SwiftUI
import WatchKit

struct ThreadsView: View {
  let server: Server
  let unpair: () -> Void
  @State private var threads: [ThreadRow]?
  @State private var error: String?
  @State private var usage: [AgentUsage] = []
  @State private var usageFetched = Date.distantPast
  @Environment(\.scenePhase) private var phase

  var body: some View {
    List {
      Section { summary }.listRowBackground(Color.clear)
      if !usage.isEmpty {
        NavigationLink(value: Route.usage) { UsageStrip(usage: usage) }
          .listRowBackground(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(.white.opacity(0.08)))
      }
      if let error {
        Label(error, systemImage: "wifi.exclamationmark").font(.caption2).foregroundStyle(Theme.rose)
          .listRowBackground(Color.clear)
      }
      ForEach(sorted) { thread in
        NavigationLink(value: thread) { ThreadCell(thread: thread) }
          .doubleTapTarget(thread.id == sorted.first(where: { $0.state == .needsApproval })?.id)
          .listRowBackground(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
              .fill(thread.state == .needsApproval ? Theme.amber.opacity(0.2) : .white.opacity(0.08))
              .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous)
                .strokeBorder(thread.state == .needsApproval ? Theme.amber.opacity(0.45) : .clear, lineWidth: 1))
          )
      }
      Button("Unpair", systemImage: "link.badge.plus", role: .destructive, action: unpair)
        .font(.footnote).foregroundStyle(.secondary).listRowBackground(Color.clear)
    }
    .listStyle(.carousel)
    .navigationTitle("Wrist")
    .containerBackground(Theme.glow(waiting > 0 ? Theme.amber : .indigo), for: .navigation)
    .navigationDestination(for: ThreadRow.self) { ThreadView(server: server, thread: $0) }
    .navigationDestination(for: Route.self) { _ in UsageView(server: server, usage: usage) }
    // ponytail: polls every 5s while visible; switch to orchestration.subscribeShell if battery matters.
    .task(id: phase) {
      while phase == .active, !Task.isCancelled {
        await refresh()
        try? await Task.sleep(for: .seconds(5))
      }
    }
  }

  private var waiting: Int { threads?.filter { $0.state == .needsApproval }.count ?? 0 }

  @ViewBuilder private var summary: some View {
    if threads == nil {
      ProgressView().frame(maxWidth: .infinity)
    } else if waiting > 0 {
      VStack(alignment: .leading, spacing: 2) {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          Text("\(waiting)").font(.system(size: 44, weight: .heavy, design: .rounded)).foregroundStyle(Theme.amber)
            .contentTransition(.numericText())
          Text(waiting == 1 ? "agent is\nwaiting for you" : "agents are\nwaiting for you")
            .font(.system(.footnote, design: .rounded).weight(.semibold)).foregroundStyle(.white.opacity(0.85))
        }
        if #available(watchOS 11, *) {
          Label("Double-tap to review", systemImage: "hand.tap.fill")
            .font(.system(size: 11, design: .rounded)).foregroundStyle(.secondary)
        }
      }
    } else {
      Label {
        Text("All clear").font(.system(.title3, design: .rounded).weight(.bold))
      } icon: {
        Image(systemName: "checkmark.seal.fill").foregroundStyle(Theme.mint)
      }
    }
  }

  private var sorted: [ThreadRow] {
    (threads ?? []).sorted { ($0.state.rank, $1.updatedAt) < ($1.state.rank, $0.updatedAt) }
  }

  private func refresh() async {
    do {
      let fresh = try await server.threads()
      if let threads, fresh.filter({ $0.state == .needsApproval }).count > threads.filter({ $0.state == .needsApproval }).count {
        WKInterfaceDevice.current().play(.notification)
      }
      withAnimation(.snappy) { threads = fresh }
      error = nil
      // Limits move slowly and getConfig is ~200 KB, so fetch them once a minute.
      if Date.now.timeIntervalSince(usageFetched) > 60, let fresh = try? await server.usage() {
        usageFetched = .now
        withAnimation(.smooth) { usage = fresh }
      }
    } catch Server.Failure.unauthorized {
      unpair() // Token expired or the computer revoked this watch.
    } catch { self.error = error.localizedDescription }
  }
}

struct ThreadCell: View {
  let thread: ThreadRow

  var body: some View {
    HStack(alignment: .top, spacing: 10) {
      StatusGlyph(state: thread.state)
      VStack(alignment: .leading, spacing: 3) {
        Text(thread.title).font(.system(.headline, design: .rounded)).lineLimit(2)
        Text(subtitle).font(.caption2).foregroundStyle(thread.state == .needsApproval ? Theme.amber : .secondary).lineLimit(2)
        if let updated = thread.updated {
          Text(updated, format: .relative(presentation: .named, unitsStyle: .abbreviated))
            .font(.system(size: 11, design: .rounded)).foregroundStyle(.tertiary)
        }
      }
    }
    .padding(.vertical, 6)
  }

  private var subtitle: String {
    switch thread.state {
    case .needsApproval: Kind.title(thread.pendingKind)
    case .running: thread.lastMessage ?? "Working…"
    case .failed: "Stopped with an error"
    case .done: thread.lastMessage ?? thread.status.capitalized
    }
  }
}

struct ThreadView: View {
  let server: Server
  let thread: ThreadRow
  @State private var prompt: String?
  @State private var error: String?
  @State private var result: Bool?
  @State private var sending = false
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 10) {
        if thread.pendingRequestID != nil {
          Label(Kind.title(thread.pendingKind), systemImage: Kind.symbol(thread.pendingKind))
            .font(.system(.caption, design: .rounded).weight(.bold)).foregroundStyle(Theme.amber)
            .textCase(.uppercase)
        } else {
          Label(thread.status.capitalized, systemImage: thread.state.symbol)
            .font(.system(.caption, design: .rounded).weight(.bold)).foregroundStyle(thread.state.color)
        }
        Text(thread.title).font(.system(.title3, design: .rounded).weight(.bold)).fixedSize(horizontal: false, vertical: true)
        if thread.pendingRequestID != nil {
          codeCard
        } else if let message = thread.lastMessage {
          Text(message).font(.footnote).padding(10).frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(.white.opacity(0.08)))
        }
        if let error { Text(error).font(.caption2).foregroundStyle(Theme.rose) }
      }
    }
    .containerBackground(Theme.glow(thread.pendingRequestID != nil ? Theme.amber : thread.state.color), for: .navigation)
    .toolbar {
      if let requestID = thread.pendingRequestID, result == nil {
        ToolbarItemGroup(placement: .bottomBar) {
          Button { answer(requestID, approve: false) } label: { Image(systemName: "xmark").fontWeight(.black).foregroundStyle(.white) }
            .tint(Theme.rose).disabled(sending)
          Spacer()
          Button { answer(requestID, approve: true) } label: { Image(systemName: "checkmark").fontWeight(.black).foregroundStyle(.black) }
            .tint(Theme.mint).disabled(sending)
        }
      }
    }
    .overlay { if let result { ResultBurst(approved: result) } }
    .task {
      guard let requestID = thread.pendingRequestID else { return }
      prompt = try? await server.prompt(threadID: thread.id, requestID: requestID)
    }
  }

  private var codeCard: some View {
    HStack(alignment: .top, spacing: 6) {
      if thread.pendingKind == "command" { Text("$").foregroundStyle(Theme.amber) }
      Text(prompt ?? "Loading…").foregroundStyle(prompt == nil ? .secondary : .primary)
    }
    .font(.system(size: 13, weight: .medium, design: .monospaced))
    .padding(10)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(.black.opacity(0.55)))
    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Theme.amber.opacity(0.35), lineWidth: 1))
  }

  private func answer(_ requestID: String, approve: Bool) {
    sending = true
    Task {
      do {
        try await server.respond(threadID: thread.id, requestID: requestID, decision: approve ? "accept" : "decline")
        WKInterfaceDevice.current().play(approve ? .success : .failure)
        withAnimation(.bouncy) { result = approve }
        try? await Task.sleep(for: .seconds(1.1))
        dismiss()
      } catch {
        self.error = error.localizedDescription
        sending = false
      }
    }
  }
}

struct ResultBurst: View {
  let approved: Bool
  @State private var shown = false

  var body: some View {
    let color = approved ? Theme.mint : Theme.rose
    VStack(spacing: 8) {
      Image(systemName: approved ? "checkmark.circle.fill" : "xmark.circle.fill")
        .font(.system(size: 64, weight: .bold)).foregroundStyle(color)
        .symbolEffect(.bounce, value: shown)
      Text(approved ? "Approved" : "Denied").font(.system(.title3, design: .rounded).weight(.bold))
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(RadialGradient(colors: [color.opacity(0.45), .black], center: .center, startRadius: 0, endRadius: 160))
    .ignoresSafeArea()
    .transition(.opacity.combined(with: .scale(scale: 0.9)))
    .onAppear { shown = true }
  }
}
