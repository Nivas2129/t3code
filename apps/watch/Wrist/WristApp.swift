import SwiftUI

@main
struct WristApp: App {
  @State private var server = Keychain.load()

  var body: some Scene {
    WindowGroup {
      NavigationStack {
        if let server {
          TabView {
            ThreadsView(server: server, unpair: { Keychain.save(nil); self.server = nil })
            UsagePage(server: server)
          }
          .tabViewStyle(.verticalPage)
        } else {
          PairView { Keychain.save($0); server = $0 }
        }
      }
      .tint(Theme.peach)    }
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
        Blob(mood: .calm, color: Theme.peach, size: 58)
        Text("Hi, I'm Wrist!").font(Theme.rounded(.title3, .heavy))
        Text("Let's meet your computer").font(Theme.rounded(.footnote, .regular)).foregroundStyle(.secondary)

        TextField("Pairing URL", text: $url).textContentType(.URL)
        TextField("Code (optional)", text: $code)
        Button {
          busy = true
          Task {
            do { onPaired(try await Server.pair(input: url, code: code)) } catch { self.error = error.localizedDescription }
            busy = false
          }
        } label: {
          if busy { ProgressView() } else { Text("Pair").font(Theme.rounded(.body, .bold)) }
        }
        .buttonStyle(.borderedProminent).tint(Theme.peach).foregroundStyle(Theme.ink)
        .disabled(url.isEmpty || busy)
        if let error { Text(error).font(.caption2).foregroundStyle(Theme.pink) }
        Text("Run `t3 pair` on your computer.\nUnofficial · not affiliated with T3 Tools.")
          .font(.system(size: 11, design: .rounded)).multilineTextAlignment(.center).foregroundStyle(.tertiary)
      }
    }
    .containerBackground(Theme.glow(Theme.peach), for: .navigation)
  }
}
