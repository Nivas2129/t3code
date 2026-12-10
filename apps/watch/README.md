# Wrist (unofficial Apple Watch companion)

An unofficial Apple Watch app built from the T3 Code source. It is not affiliated with, endorsed by,
or maintained by T3 Tools, Inc.

It does three things:

- Pair with a T3 Code server
- List threads, with the ones waiting for approval first
- Approve or deny a pending command, file change, or permission request
- Show usage rings for each agent's plan limits: session in green, weekly in amber, extra windows in violet
- On Series 9 or later and Ultra 2, double-tap opens the thread that has waited longest. It never approves.

## Run it

1. Open `Wrist.xcodeproj` in Xcode 26 or later. Choose your team under Signing, then run it on an Apple Watch or the watchOS simulator.
2. On the computer running T3 Code, run `t3 pair`. For a watch away from your desk, use `t3 pair --tailscale`.
3. Enter the pairing URL on the watch.

The watch talks to the server directly over the network. It does not go through the phone app. It
asks only for `orchestration:read` and `orchestration:operate`, and it keeps the token in the
Keychain. Plain `http://` works only for local network and Tailscale addresses. Anywhere else, use HTTPS.

## How it talks to the server

- Pairing: `POST /oauth/token`, which exchanges the pairing code for a bearer token
- Thread list: `GET /api/orchestration/shell`, refreshed every 5 seconds while the app is open
- Command text: `GET /api/orchestration/threads/:id/bounded`
- Usage limits: `server.getConfig` over `/ws`, at most once a minute (the reply is about 200 KB)
- Answer: a single `orchestration.dispatchCommand` call (`runtime-request.respond`) over `/ws`

Not supported yet: notifications, replies, T3 Connect relay environments, and token renewal. The
token lasts 30 days, after which you pair again.
