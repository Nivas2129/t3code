import Foundation
import Security

/// Talks to a T3 Code server with a bearer token from pairing.
/// Reads use HTTP; answering an approval is one `orchestration.dispatchCommand` RPC over the socket.
struct Server: Codable {
  var baseURL: URL
  var token: String

  enum Failure: LocalizedError {
    case badURL, unauthorized, http(Int), rpc(String), protocolMismatch
    var errorDescription: String? {
      switch self {
      case .badURL: "Enter the pairing URL, or a server URL and code."
      case .unauthorized: "That pairing code was used or expired. Run t3 pair again."
      case let .http(code): "Server error (\(code))."
      case let .rpc(message): message
      case .protocolMismatch: "This server speaks a different protocol version."
      }
    }
  }

  // MARK: Pairing

  /// Accepts `https://host/pair#token=CODE`, or a bare server URL plus a code typed separately.
  static func pair(input: String, code: String) async throws -> Server {
    guard var parts = URLComponents(string: input.trimmingCharacters(in: .whitespaces)),
          parts.scheme == "http" || parts.scheme == "https", parts.host != nil
    else { throw Failure.badURL }
    let fragmentToken = parts.fragment.flatMap { URLComponents(string: "?\($0)")?.queryItems?.first { $0.name == "token" }?.value }
    let queryToken = parts.queryItems?.first { $0.name == "token" }?.value
    guard let credential = fragmentToken ?? queryToken ?? (code.isEmpty ? nil : code) else { throw Failure.badURL }
    parts.path = ""; parts.query = nil; parts.fragment = nil
    guard let base = parts.url else { throw Failure.badURL }

    let descriptor = try await json(URLRequest(url: base.appending(path: ".well-known/t3/environment")))
    guard (descriptor["orchestrationProtocolVersion"] as? Int ?? 1) == 2 else { throw Failure.protocolMismatch }

    var request = URLRequest(url: base.appending(path: "oauth/token"))
    request.httpMethod = "POST"
    request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
    var form = URLComponents()
    form.queryItems = [
      .init(name: "grant_type", value: "urn:ietf:params:oauth:grant-type:token-exchange"),
      .init(name: "subject_token", value: credential),
      .init(name: "subject_token_type", value: "urn:t3:params:oauth:token-type:environment-bootstrap"),
      .init(name: "requested_token_type", value: "urn:ietf:params:oauth:token-type:access_token"),
      .init(name: "scope", value: "orchestration:read orchestration:operate"),
      .init(name: "client_label", value: "Apple Watch"),
      .init(name: "client_device_type", value: "mobile"),
      .init(name: "client_os", value: "watchOS"),
    ]
    request.httpBody = form.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B").data(using: .utf8)
    guard let token = try await json(request)["access_token"] as? String else { throw Failure.rpc("No token in reply") }
    return Server(baseURL: base, token: token)
  }

  // MARK: Reads

  func threads() async throws -> [ThreadRow] {
    let shell = try await Self.json(authed("api/orchestration/shell"))
    return (shell["threads"] as? [[String: Any]] ?? []).compactMap(ThreadRow.init)
  }

  /// The command or question text for a pending request, found in the thread's bounded snapshot.
  func prompt(threadID: String, requestID: String) async throws -> String? {
    let snapshot = try await Self.json(authed("api/orchestration/threads/\(threadID.pathEscaped)/bounded"))
    return Self.approvalPrompt(in: snapshot, requestID: requestID)
  }

  static func approvalPrompt(in value: Any, requestID: String) -> String? {
    if let object = value as? [String: Any] {
      if object["type"] as? String == "approval_request", object["requestId"] as? String == requestID {
        return object["prompt"] as? String
      }
      return object.values.lazy.compactMap { approvalPrompt(in: $0, requestID: requestID) }.first
    }
    if let array = value as? [Any] {
      return array.lazy.compactMap { approvalPrompt(in: $0, requestID: requestID) }.first
    }
    return nil
  }

  // MARK: Writes

  /// `decision` is `accept` or `decline`.
  func respond(threadID: String, requestID: String, decision: String) async throws {
    _ = try await rpc("orchestration.dispatchCommand", [
      "type": "runtime-request.respond", "commandId": UUID().uuidString.lowercased(),
      "threadId": threadID, "requestId": requestID, "decision": decision,
    ])
  }

  /// Each agent's plan limits (session, weekly…) from `server.getConfig`. Agents with none are left out.
  func usage() async throws -> [AgentUsage] {
    let config = try await rpc("server.getConfig", [:]) as? [String: Any]
    return (config?["providers"] as? [[String: Any]] ?? []).compactMap(AgentUsage.init)
  }

  private func rpc(_ tag: String, _ payload: [String: Any]) async throws -> Any? {
    var ticketRequest = authed("api/auth/websocket-ticket/rpc")
    ticketRequest.httpMethod = "POST"
    guard let ticket = try await Self.json(ticketRequest)["ticket"] as? String else { throw Failure.rpc("No socket ticket") }

    var socketURL = URLComponents(url: baseURL.appending(path: "ws"), resolvingAgainstBaseURL: false)!
    socketURL.scheme = baseURL.scheme == "https" ? "wss" : "ws"
    socketURL.queryItems = [.init(name: "orchestrationProtocol", value: "2"), .init(name: "wsTicket", value: ticket)]
    let socket = URLSession.shared.webSocketTask(with: socketURL.url!)
    socket.maximumMessageSize = 8 << 20 // server.getConfig is ~200 KB; the 1 MB default is too tight.
    socket.resume()
    defer { socket.cancel(with: .normalClosure, reason: nil) }

    let request: [String: Any] = ["_tag": "Request", "id": "1", "tag": tag, "payload": payload, "headers": []]
    try await socket.send(.string(String(decoding: try JSONSerialization.data(withJSONObject: request), as: UTF8.self)))
    while true {
      guard case let .string(text) = try await socket.receive(),
            let message = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
            message["_tag"] as? String == "Exit", let exit = message["exit"] as? [String: Any]
      else { continue }
      if exit["_tag"] as? String == "Success" { return exit["value"] }
      throw Failure.rpc("Server refused: \(String(describing: exit["cause"]).prefix(160))")
    }
  }

  // MARK: Plumbing

  private func authed(_ path: String) -> URLRequest {
    var request = URLRequest(url: URL(string: path, relativeTo: baseURL)!)
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    request.setValue("2", forHTTPHeaderField: "x-t3-orchestration-protocol")
    return request
  }

  private static func json(_ request: URLRequest) async throws -> [String: Any] {
    let data: Data, response: URLResponse
    do { (data, response) = try await URLSession.shared.data(for: request) } catch let error as URLError {
      throw Failure.rpc(error.code == .timedOut ? "Your computer isn't answering." : "Can't reach your computer.")
    }
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    if status == 401 || (status == 400 && request.url?.path == "/oauth/token") { throw Failure.unauthorized }
    guard (200..<300).contains(status) else { throw Failure.http(status) }
    return try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
  }
}

struct ThreadRow: Identifiable, Hashable {
  enum State { case needsApproval, running, failed, done }

  let id: String
  let title: String
  let status: String
  let pendingRequestID: String?
  let pendingKind: String?
  let lastMessage: String?
  let updatedAt: String

  init?(_ json: [String: Any]) {
    guard let id = json["id"] as? String, json["archivedAt"] is NSNull || json["archivedAt"] == nil,
          json["deletedAt"] is NSNull || json["deletedAt"] == nil
    else { return nil }
    self.id = id
    title = json["title"] as? String ?? "Untitled"
    status = json["status"] as? String ?? "idle"
    let pending = json["pendingRuntimeRequest"] as? [String: Any]
    let kind = pending?["kind"] as? String
    // Same filter as the web client: these are not answerable approvals.
    let answerable = kind.map { !["auth_refresh", "dynamic_tool_call", "user_input"].contains($0) } ?? false
    pendingRequestID = answerable ? pending?["id"] as? String : nil
    pendingKind = answerable ? kind : nil
    lastMessage = (json["latestVisibleMessage"] as? [String: Any])?["text"] as? String
    updatedAt = json["updatedAt"] as? String ?? ""
  }

  var state: State {
    if pendingRequestID != nil { return .needsApproval }
    if ["preparing", "queued", "starting", "running", "waiting"].contains(status) { return .running }
    return ["failed", "interrupted"].contains(status) ? .failed : .done
  }

  var updated: Date? { Date.iso(updatedAt) }
}

struct AgentUsage: Identifiable {
  struct Window: Identifiable {
    let id: String
    let kind: String
    let label: String
    let used: Double
    let resetsAt: Date?
  }

  let id: String
  let name: String
  let windows: [Window]

  init?(_ json: [String: Any]) {
    guard json["enabled"] as? Bool != false, let id = json["instanceId"] as? String,
          let raw = (json["usageLimits"] as? [String: Any])?["windows"] as? [[String: Any]], !raw.isEmpty
    else { return nil }
    self.id = id
    name = json["displayName"] as? String ?? id
    windows = raw.compactMap { window in
      guard let id = window["id"] as? String, let used = window["usedPercent"] as? Double else { return nil }
      return Window(
        id: id, kind: window["kind"] as? String ?? "other", label: window["label"] as? String ?? id,
        used: min(max(used / 100, 0), 1),
        resetsAt: (window["resetsAt"] as? String).flatMap(Date.iso)
      )
    }
  }
}

extension Date {
  static func iso(_ text: String) -> Date? {
    (try? Date(text, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: true))) ?? (try? Date(text, strategy: .iso8601))
  }
}

private extension String {
  var pathEscaped: String { addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(["/", ":"])) ?? self }
}

/// The bearer token can operate agents on the host, so it lives in the Keychain, not UserDefaults.
enum Keychain {
  private static var query: [String: Any] { [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "wrist.server"] }

  static func load() -> Server? {
    var result: AnyObject?
    guard SecItemCopyMatching(query.merging([kSecReturnData as String: true]) { $1 } as CFDictionary, &result) == errSecSuccess,
          let data = result as? Data
    else { return nil }
    return try? JSONDecoder().decode(Server.self, from: data)
  }

  static func save(_ server: Server?) {
    SecItemDelete(query as CFDictionary)
    guard let server, let data = try? JSONEncoder().encode(server) else { return }
    SecItemAdd(query.merging([kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil)
  }
}
