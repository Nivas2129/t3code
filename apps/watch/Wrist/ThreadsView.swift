import SwiftUI
import WatchKit

struct ThreadsView: View {
  let server: Server
  let unpair: () -> Void
  @State private var threads: [ThreadRow]?
  @State private var error: String?
  @Environment(\.scenePhase) private var phase

  var body: some View {
    List {
      header.listRowBackground(Color.clear)
      if let error {
        Text(error).font(Theme.rounded(.caption2, .regular)).foregroundStyle(Theme.pink).listRowBackground(Color.clear)
      }
      ForEach(sorted) { thread in
        NavigationLink(value: thread) { ThreadCell(thread: thread) }
          .doubleTapTarget(thread.id == sorted.first?.id && thread.state == .needsApproval)
          .listRowBackground(RoundedRectangle(cornerRadius: 24, style: .continuous)
            .fill(thread.state == .needsApproval ? Theme.peach.opacity(0.2) : .white.opacity(0.07)))
      }
      Button("Unpair", action: unpair)
        .font(Theme.rounded(.footnote)).foregroundStyle(.secondary).listRowBackground(Color.clear)
    }
    .containerBackground(Theme.glow(waiting > 0 ? Theme.peach : Theme.lavender), for: .tabView)
    .navigationDestination(for: ThreadRow.self) { ThreadView(server: server, thread: $0) }
    // ponytail: polls every 5s while visible; switch to orchestration.subscribeShell if battery matters.
    .task(id: phase) {
      while phase == .active, !Task.isCancelled {
        await refresh()
        try? await Task.sleep(for: .seconds(5))
      }
    }
  }

  private var waiting: Int { threads?.filter { $0.state == .needsApproval }.count ?? 0 }

  private var header: some View {
    VStack(spacing: 6) {
      Blob(mood: threads == nil ? .sleepy : waiting > 0 ? .alert : .happy, color: waiting > 0 ? Theme.peach : Theme.mint, size: 50)
        .id(waiting > 0)
      Text(threads == nil ? "Waking up…" : waiting > 0 ? "\(waiting) \(waiting == 1 ? "needs" : "need") you" : "All quiet")
        .font(Theme.rounded(.title3, .bold))
        .contentTransition(.numericText())
      if threads != nil, waiting == 0 {
        Text("Your agents are happy").font(Theme.rounded(.caption2, .regular)).foregroundStyle(.secondary)
      }
    }
    .frame(maxWidth: .infinity)
    .padding(.bottom, 4)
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
    } catch Server.Failure.unauthorized {
      unpair() // Token expired or the computer revoked this watch.
    } catch { self.error = error.localizedDescription }
  }
}

struct ThreadCell: View {
  let thread: ThreadRow

  var body: some View {
    HStack(spacing: 10) {
      Circle().fill(thread.state.color).frame(width: 9, height: 9).shadow(color: thread.state.color, radius: 3)
      VStack(alignment: .leading, spacing: 5) {
        Text(thread.title).font(Theme.rounded(.body)).lineLimit(2)
        if thread.state == .needsApproval {
          Text(Kind.pill(thread.pendingKind))
            .font(Theme.rounded(.caption2, .bold)).foregroundStyle(Theme.ink)
            .padding(.horizontal, 8).padding(.vertical, 2)
            .background(Capsule().fill(Theme.peach))
        }
      }
    }
    .padding(.vertical, 8)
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

  private var pending: Bool { thread.pendingRequestID != nil }

  var body: some View {
    ScrollView {
      VStack(spacing: 10) {
        HStack(spacing: 8) {
          Blob(mood: thread.state.mood, color: thread.state.color, size: 34)
          VStack(alignment: .leading, spacing: 1) {
            Text(pending ? Kind.question(thread.pendingKind) : thread.title)
              .font(Theme.rounded(.headline, .bold)).lineLimit(2)
            Text(pending ? thread.title : thread.status.capitalized)
              .font(Theme.rounded(.caption2, .regular)).foregroundStyle(.secondary).lineLimit(1)
          }
          Spacer(minLength: 0)
        }
        if pending {
          card(prompt ?? "…", mono: true)
        } else if let message = thread.lastMessage {
          card(message, mono: false)
        }
        if let error { Text(error).font(.caption2).foregroundStyle(Theme.pink) }
      }
      .padding(.bottom, pending ? 40 : 0) // Room to scroll the card above the floating buttons.
    }
    .containerBackground(Theme.glow(thread.state.color), for: .navigation)
    .toolbar {
      if let requestID = thread.pendingRequestID, result == nil {
        ToolbarItemGroup(placement: .bottomBar) {
          Button { answer(requestID, approve: false) } label: {
            Image(systemName: "xmark").fontWeight(.black).foregroundStyle(Theme.ink)
          }
          .tint(Theme.pink).disabled(sending)
          Spacer()
          Button { answer(requestID, approve: true) } label: {
            Image(systemName: "checkmark").fontWeight(.black).foregroundStyle(Theme.ink)
          }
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

  private func card(_ text: String, mono: Bool) -> some View {
    Text(text)
      .font(mono ? .system(size: 12, weight: .medium, design: .monospaced) : Theme.rounded(.footnote, .regular))
      .padding(12)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(.white.opacity(0.08)))
  }

  private func answer(_ requestID: String, approve: Bool) {
    sending = true
    Task {
      do {
        try await server.respond(threadID: thread.id, requestID: requestID, decision: approve ? "accept" : "decline")
        WKInterfaceDevice.current().play(approve ? .success : .failure)
        withAnimation(.bouncy) { result = approve }
        try? await Task.sleep(for: .seconds(1.2))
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
  private let sparkles: [(x: CGFloat, y: CGFloat, size: CGFloat)] = [(-52, -30, 14), (50, -42, 18), (-42, 34, 10), (54, 24, 12), (4, -62, 10)]

  var body: some View {
    let color = approved ? Theme.mint : Theme.pink
    VStack(spacing: 12) {
      ZStack {
        if approved {
          ForEach(sparkles.indices, id: \.self) { index in
            let sparkle = sparkles[index]
            Image(systemName: "sparkle")
              .font(.system(size: sparkle.size, weight: .bold))
              .foregroundStyle(index.isMultiple(of: 2) ? Theme.peach : Theme.lavender)
              .offset(x: sparkle.x, y: sparkle.y)
              .scaleEffect(shown ? 1 : 0.2).opacity(shown ? 1 : 0)
          }
        }
        Blob(mood: approved ? .happy : .sad, color: color, size: 74)
      }
      Text(approved ? "Yay, approved!" : "Okay, denied").font(Theme.rounded(.title3, .bold))
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(RadialGradient(colors: [color.opacity(0.35), .black], center: .center, startRadius: 0, endRadius: 170))
    .ignoresSafeArea()
    .transition(.opacity)
    .onAppear { withAnimation(.spring(response: 0.5, dampingFraction: 0.5).delay(0.1)) { shown = true } }
  }
}
