import SwiftUI

enum Theme {
  static let amber = Color(red: 1, green: 0.62, blue: 0.04)
  static let mint = Color(red: 0.2, green: 0.9, blue: 0.6)
  static let rose = Color(red: 1, green: 0.27, blue: 0.36)
  static let violet = Color(red: 0.55, green: 0.5, blue: 1)
  static let ink = Color(red: 0.05, green: 0.05, blue: 0.09)

  static func glow(_ color: Color) -> LinearGradient {
    LinearGradient(colors: [color.opacity(0.45), ink, .black], startPoint: .top, endPoint: .bottom)
  }
}

extension ThreadRow.State {
  var rank: Int {
    switch self { case .needsApproval: 0; case .running: 1; case .failed: 2; case .done: 3 }
  }

  var color: Color {
    switch self { case .needsApproval: Theme.amber; case .running: Theme.mint; case .failed: Theme.rose; case .done: .gray }
  }

  var symbol: String {
    switch self {
    case .needsApproval: "hand.raised.fill"
    case .running: "waveform"
    case .failed: "exclamationmark.triangle.fill"
    case .done: "checkmark"
    }
  }
}

struct StatusGlyph: View {
  let state: ThreadRow.State

  var body: some View {
    Image(systemName: state.symbol)
      .font(.system(size: 13, weight: .bold))
      .foregroundStyle(state == .done ? .white.opacity(0.7) : state.color)
      .symbolEffect(.variableColor.iterative, isActive: state == .running)
      .frame(width: 30, height: 30)
      .background(Circle().fill(state.color.opacity(state == .done ? 0.15 : 0.22)))
      .overlay(Circle().strokeBorder(state.color.opacity(0.35), lineWidth: 1))
  }
}

enum Kind {
  static func title(_ kind: String?) -> String {
    switch kind {
    case "command": "Run command"
    case "file-read": "Read file"
    case "file-change": "Edit files"
    case "mcp-elicitation": "Tool request"
    default: "Permission"
    }
  }

  static func symbol(_ kind: String?) -> String {
    switch kind {
    case "command": "terminal.fill"
    case "file-read": "doc.text.magnifyingglass"
    case "file-change": "pencil.and.list.clipboard"
    case "mcp-elicitation": "puzzlepiece.extension.fill"
    default: "lock.shield.fill"
    }
  }
}
