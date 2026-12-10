import SwiftUI

enum Theme {
  static let peach = Color(red: 1, green: 0.72, blue: 0.55)
  static let mint = Color(red: 0.55, green: 0.93, blue: 0.78)
  static let lavender = Color(red: 0.74, green: 0.68, blue: 1)
  static let pink = Color(red: 1, green: 0.58, blue: 0.7)
  static let ink = Color(red: 0.17, green: 0.12, blue: 0.16)

  static func glow(_ color: Color) -> LinearGradient {
    LinearGradient(colors: [color.opacity(0.32), Color(red: 0.06, green: 0.05, blue: 0.09), .black], startPoint: .top, endPoint: .bottom)
  }

  static func rounded(_ style: Font.TextStyle, _ weight: Font.Weight = .semibold) -> Font {
    .system(style, design: .rounded).weight(weight)
  }
}

extension ThreadRow.State {
  var rank: Int {
    switch self { case .needsApproval: 0; case .running: 1; case .failed: 2; case .done: 3 }
  }

  var color: Color {
    switch self { case .needsApproval: Theme.peach; case .running: Theme.mint; case .failed: Theme.pink; case .done: Theme.lavender }
  }

  var mood: Blob.Mood {
    switch self { case .needsApproval: .alert; case .running: .calm; case .failed: .sad; case .done: .happy }
  }
}

enum Kind {
  static func pill(_ kind: String?) -> String {
    switch kind {
    case "command": "Run command?"
    case "file-read": "Read a file?"
    case "file-change": "Edit files?"
    case "mcp-elicitation": "Use a tool?"
    default: "Allow?"
    }
  }

  static func question(_ kind: String?) -> String {
    switch kind {
    case "command": "Can I run this?"
    case "file-read": "Can I read this?"
    case "file-change": "Can I edit this?"
    case "mcp-elicitation": "Can I use this tool?"
    default: "Is this okay?"
    }
  }
}

/// Wrist's mascot. Its face says how your agents are doing.
struct Blob: View {
  enum Mood { case calm, alert, happy, sad, sleepy }

  var mood: Mood = .calm
  var color: Color = Theme.peach
  var size: CGFloat = 56
  @State private var popped = false

  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: size * 0.42, style: .continuous)
        .fill(color)
        .overlay(RoundedRectangle(cornerRadius: size * 0.42, style: .continuous)
          .fill(LinearGradient(colors: [.white.opacity(0.4), .clear], startPoint: .top, endPoint: .center)))
        .frame(width: size, height: size * 0.88)
        .shadow(color: color.opacity(0.5), radius: size * 0.2)
      HStack(spacing: size * 0.22) { eye; eye }.offset(y: -size * 0.06)
      HStack(spacing: size * 0.44) { cheek; cheek }.offset(y: size * 0.1)
      mouth.offset(y: size * 0.15)
    }
    .frame(width: size, height: size)
    .scaleEffect(popped ? 1 : 0.8)
    .onAppear { withAnimation(.spring(response: 0.4, dampingFraction: 0.45)) { popped = true } }
  }

  private var line: StrokeStyle { StrokeStyle(lineWidth: size * 0.05, lineCap: .round) }

  @ViewBuilder private var eye: some View {
    let d = size * 0.11
    switch mood {
    case .happy: Circle().trim(from: 0.58, to: 0.92).stroke(Theme.ink, style: line).frame(width: d * 1.5, height: d * 1.5).offset(y: d * 0.3)
    case .sleepy: Capsule().fill(Theme.ink).frame(width: d * 1.3, height: size * 0.045)
    case .alert:
      Circle().fill(Theme.ink).frame(width: d * 1.35, height: d * 1.35)
        .overlay(Circle().fill(.white).frame(width: d * 0.45, height: d * 0.45).offset(x: d * 0.22, y: -d * 0.22))
    case .calm, .sad: Capsule().fill(Theme.ink).frame(width: d, height: d * 1.3)
    }
  }

  private var cheek: some View {
    Ellipse().fill(Theme.pink.opacity(0.6)).frame(width: size * 0.14, height: size * 0.08)
  }

  @ViewBuilder private var mouth: some View {
    switch mood {
    case .alert: Circle().stroke(Theme.ink, lineWidth: size * 0.04).frame(width: size * 0.1, height: size * 0.1)
    case .sad: Circle().trim(from: 0.62, to: 0.88).stroke(Theme.ink, style: line).frame(width: size * 0.22, height: size * 0.22).offset(y: size * 0.1)
    case .sleepy: Capsule().fill(Theme.ink).frame(width: size * 0.08, height: size * 0.04)
    case .calm, .happy: Circle().trim(from: 0.12, to: 0.38).stroke(Theme.ink, style: line).frame(width: size * 0.2, height: size * 0.2).offset(y: -size * 0.07)
    }
  }
}

extension View {
  /// Double-tap (Series 9+, Ultra 2) presses this control. It opens a thread, never approves one.
  @ViewBuilder func doubleTapTarget(_ enabled: Bool) -> some View {
    if #available(watchOS 11, *), enabled { handGestureShortcut(.primaryAction) } else { self }
  }
}
