import SwiftUI

@main
struct WristApp: App {
  @State private var server = Keychain.load()

  var body: some Scene {
    WindowGroup {
      NavigationStack {
        if let server {
          ThreadsView(server: server, unpair: { Keychain.save(nil); self.server = nil })
        } else {
          PairView { Keychain.save($0); server = $0 }
        }
      }
    }
  }
}

struct PairView: View {
  let onPaired: (Server) -> Void
  @State private var url = ""
  @State private var code = ""
  @State private var error: String?
  @State private var busy = false

  var body: some View {
    Form {
      Section {
        TextField("Pairing or server URL", text: $url).textContentType(.URL)
        TextField("Code (if not in URL)", text: $code)
      } footer: {
        Text("Run `t3 pair` on your computer. Unofficial companion, not affiliated with T3 Tools.")
      }
      Button(busy ? "Pairing…" : "Pair") {
        busy = true
        Task {
          do { onPaired(try await Server.pair(input: url, code: code)) } catch { self.error = error.localizedDescription }
          busy = false
        }
      }
      .disabled(url.isEmpty || busy)
      if let error { Text(error).foregroundStyle(.red).font(.footnote) }
    }
    .navigationTitle("Wrist")
  }
}
