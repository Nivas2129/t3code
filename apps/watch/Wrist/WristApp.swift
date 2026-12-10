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
      .tint(Theme.amber)    }
  }
}

struct PairView: View {
  let onPaired: (Server) -> Void
  @State private var url = ""
  @State private var code = ""
  @State private var error: String?
  @State private var busy = false

  var body: some View {
    ScrollView {
      VStack(spacing: 10) {
        Image(systemName: "hand.raised.fingers.spread.fill")
          .font(.system(size: 26, weight: .bold)).foregroundStyle(.black)
          .frame(width: 54, height: 54)
          .background(Circle().fill(LinearGradient(colors: [Theme.amber, .orange], startPoint: .topLeading, endPoint: .bottomTrailing)))
          .shadow(color: Theme.amber.opacity(0.6), radius: 12)
        Text("Wrist").font(.system(.title2, design: .rounded).weight(.heavy))
        Text("Approve your agents\nfrom anywhere").font(.system(.footnote, design: .rounded))
          .multilineTextAlignment(.center).foregroundStyle(.secondary)

        TextField("Pairing URL", text: $url).textContentType(.URL)
        TextField("Code (optional)", text: $code)
        Button {
          busy = true
          Task {
            do { onPaired(try await Server.pair(input: url, code: code)) } catch { self.error = error.localizedDescription }
            busy = false
          }
        } label: {
          if busy { ProgressView() } else { Label("Pair", systemImage: "link").font(.system(.body, design: .rounded).weight(.bold)) }
        }
        .buttonStyle(.borderedProminent).tint(Theme.amber).foregroundStyle(.black)
        .disabled(url.isEmpty || busy)
        if let error { Text(error).font(.caption2).foregroundStyle(Theme.rose) }
        Text("Run `t3 pair` on your computer.\nUnofficial · not affiliated with T3 Tools.")
          .font(.system(size: 11)).multilineTextAlignment(.center).foregroundStyle(.tertiary)
      }
    }
    .containerBackground(Theme.glow(Theme.amber), for: .navigation)
  }
}
