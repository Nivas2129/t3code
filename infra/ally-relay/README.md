# Ally mail relay

Passes sealed messages between two Chief of Staff apps that cannot reach each other. It is one
Cloudflare Worker with one Durable Object per mailbox, and it fits the free plan.

Each app keeps a WebSocket open to its mailboxes, so a message arrives at once. A mailbox nobody
writes to hibernates and costs nothing, however long the app stays connected.

The relay sees mailbox ids, sizes and times. It cannot read messages: they are encrypted between the
two apps. Mail nobody fetches is deleted after 14 days, and the app that wrote it sends it again. One
mailbox holds up to 500 messages or 4 MB; the rest waits in the app that wrote it.

```bash
cd infra/ally-relay
npx wrangler deploy
```

Wrangler signs you in to Cloudflare and prints the address. Paste it into **Add a person › Mail goes
through** when you invite someone. The invite carries the address, so only one of you needs a relay.

## Keep strangers out

Without a key, anyone who learns the address can use your relay for their own mail. Set one, and the
relay answers only at `https://<address>/<key>`:

```bash
openssl rand -hex 16 | tee /dev/tty | npx wrangler secret put KEY
```

Paste the address with the key into the invite. Everyone you invite gets it with the invite. A new
key cuts off every link that uses the old address, so set it before you invite people.

Two apps that already share a network need no relay: the inviting app can carry the mail itself, at
its Tailscale or https address.
