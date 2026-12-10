import SwiftUI

struct ThreadsView: View {
  let server: Server
  let unpair: () -> Void
  @State private var threads: [ThreadRow] = []
  @State private var error: String?
  @Environment(\.scenePhase) private var phase

  var body: some View {
    List {
      if let error { Text(error).foregroundStyle(.red).font(.footnote) }
      ForEach(sorted) { thread in
        NavigationLink(value: thread) {
          HStack {
            Circle().fill(thread.state.color).frame(width: 8, height: 8)
            VStack(alignment: .leading) {
              Text(thread.title).lineLimit(2)
              if thread.state == .needsApproval { Text("Needs approval").font(.caption2).foregroundStyle(.orange) }
            }
          }
        }
      }
      Button("Unpair", role: .destructive, action: unpair)
    }
    .navigationTitle("Threads")
    .navigationDestination(for: ThreadRow.self) { ThreadView(server: server, thread: $0) }
    // ponytail: polls every 5s while visible; switch to orchestration.subscribeShell if battery matters.
    .task(id: phase) {
      while phase == .active, !Task.isCancelled {
        await refresh()
        try? await Task.sleep(for: .seconds(5))
      }
    }
  }

  private var sorted: [ThreadRow] {
    threads.sorted { ($0.state.rank, $1.updatedAt) < ($1.state.rank, $0.updatedAt) }
  }

  private func refresh() async {
    do { threads = try await server.threads(); error = nil } catch { self.error = error.localizedDescription }
  }
}

struct ThreadView: View {
  let server: Server
  let thread: ThreadRow
  @State private var prompt: String?
  @State private var error: String?
  @State private var answered = false
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        Text(thread.title).font(.headline)
        if let requestID = thread.pendingRequestID, !answered {
          Text("Approve \(thread.pendingKind ?? "request")?").font(.caption).foregroundStyle(.orange)
          Text(prompt ?? "…").font(.system(.footnote, design: .monospaced))
          Button("Approve") { answer(requestID, "accept") }.tint(.green)
          Button("Deny", role: .destructive) { answer(requestID, "decline") }
        } else if let message = thread.lastMessage {
          Text(message).font(.footnote)
        } else {
          Text(thread.status.capitalized).foregroundStyle(.secondary)
        }
        if let error { Text(error).foregroundStyle(.red).font(.footnote) }
      }
    }
    .task {
      guard let requestID = thread.pendingRequestID else { return }
      prompt = try? await server.prompt(threadID: thread.id, requestID: requestID)
    }
  }

  private func answer(_ requestID: String, _ decision: String) {
    Task {
      do {
        try await server.respond(threadID: thread.id, requestID: requestID, decision: decision)
        answered = true
        dismiss()
      } catch { self.error = error.localizedDescription }
    }
  }
}

extension ThreadRow.State {
  var rank: Int { self == .needsApproval ? 0 : self == .running ? 1 : 2 }
  var color: Color { self == .needsApproval ? .orange : self == .running ? .green : .gray }
}
