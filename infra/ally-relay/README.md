# Ally mail relay

Passes sealed messages between two Chief of Staff apps that cannot reach each other. It is one
Cloudflare Worker with one Durable Object per mailbox, and it fits the free plan.

The relay sees mailbox ids, sizes and times. It cannot read messages: they are encrypted between the
two apps. Mail nobody fetches is deleted after 14 days.

```bash
cd infra/ally-relay
npx wrangler deploy
```

Wrangler signs you in to Cloudflare and prints the address. Paste it into **Add a person › Mail goes
through** when you invite someone. The invite carries the address, so only one of you needs a relay.

Two apps that already share a network need no relay: the inviting app can carry the mail itself, at
its Tailscale or https address.
