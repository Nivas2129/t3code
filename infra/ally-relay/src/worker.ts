/// <reference types="@cloudflare/workers-types" />
// oxlint-disable effecttsgo/global-date -- a Worker has no Effect runtime.
/**
 * Mailboxes for Chief of Staff apps that cannot reach each other. It stores sealed strings until
 * their reader has them. A reader listens on a WebSocket, so mail reaches it at once, and its object
 * hibernates in between, which costs nothing. The wire format is `AllyMail*` in
 * `packages/contracts/src/ally.ts`.
 */
const MAX_BODY_BYTES = 128 * 1024;
const MAX_SEALED_CHARS = 98_304;
const MAX_ITEMS = 500;
/** Of one mailbox, so whoever knows its id cannot fill the account's storage. */
const MAX_STORED_CHARS = 4 * 1024 * 1024;
const PAGE = 50;
const PAGE_CHARS = 512 * 1024;
/** More than one, because a connection that died unnoticed is still in the list. */
const MAX_LISTENERS = 4;
const TTL_MS = 14 * 24 * 60 * 60 * 1000;
const SENDS_PER_MINUTE = 120;

interface Env {
  readonly MAILBOX: DurableObjectNamespace;
  readonly LIMIT: RateLimit;
  /** Listening opens a mailbox, so it is limited more tightly. */
  readonly LISTEN_LIMIT: RateLimit;
  /** When set, the relay's address ends in `/<KEY>` and nothing answers without it. */
  readonly KEY?: string;
}

/** Where one connection is: what it was given, and what it has said it stored. */
interface Reading {
  readonly sent: number;
  readonly acked: number;
}

const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: {
      "cache-control": "no-store",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
  });
const refuse = (status: number, error: string) => reply(status, { error });

/** Knowing a mailbox's id lets someone write to it; only the token behind the id reads it. */
export async function mailboxOf(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** One mailbox. It is reached only through the handler below, which has checked the request. */
export class MailboxObject {
  private readonly state: DurableObjectState;
  private readonly storage: DurableObjectStorage;
  // ponytail: forgotten when the object hibernates, which it does only between bursts of mail.
  private sends: ReadonlyArray<number> = [];

  constructor(state: DurableObjectState) {
    this.state = state;
    this.storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    switch (url.pathname) {
      case "/listen": {
        const { 0: client, 1: server } = new WebSocketPair();
        await this.listen(server, Number(url.searchParams.get("after")));
        return new Response(null, { status: 101, webSocket: client });
      }
      case "/send":
        return this.send(await request.text());
      default:
        for (const socket of this.state.getWebSockets()) socket.close(4000, "dropped");
        await this.storage.deleteAlarm();
        await this.storage.deleteAll();
        return reply(204);
    }
  }

  async listen(socket: WebSocket, after: number): Promise<void> {
    const { sql } = this.storage;
    const now = Date.now();
    if (!this.exists()) {
      // AUTOINCREMENT: a reader acknowledges by number, so a number must never come back. One
      // that was cleaned up starts again after what its reader has seen.
      sql.exec(
        "CREATE TABLE items (seq INTEGER PRIMARY KEY AUTOINCREMENT, sealed TEXT NOT NULL, created_at INTEGER NOT NULL)",
      );
      sql.exec("INSERT INTO items (seq, sealed, created_at) VALUES (?, '', ?)", after, now);
      await this.storage.setAlarm(now + TTL_MS);
    }
    await this.storage.put("readAt", now);
    const others = this.state.getWebSockets();
    for (const old of others.slice(0, Math.max(0, others.length - MAX_LISTENERS + 1)))
      old.close(4000, "replaced");
    this.state.acceptWebSocket(socket);
    sql.exec("DELETE FROM items WHERE seq <= ?", after);
    // The first page goes out even when it is empty: it tells the reader that it is connected.
    this.sendPage(socket, after, true);
  }

  private send(sealed: string): Response {
    const { sql } = this.storage;
    const now = Date.now();
    // Only its reader opens a mailbox, or a stranger could fill as many as they can name.
    if (!this.exists()) return refuse(404, "unknown_mailbox");
    this.sends = this.sends.filter((at) => at > now - 60_000);
    if (this.sends.length >= SENDS_PER_MINUTE) return refuse(429, "too_many");
    this.sends = [...this.sends, now];
    const { held, chars } = sql
      .exec<{ held: number; chars: number }>(
        "SELECT COUNT(*) AS held, COALESCE(SUM(LENGTH(sealed)), 0) AS chars FROM items",
      )
      .one();
    if (held >= MAX_ITEMS || chars + sealed.length > MAX_STORED_CHARS)
      return refuse(429, "mailbox_full");
    sql.exec("INSERT INTO items (sealed, created_at) VALUES (?, ?)", sealed, now);
    for (const socket of this.state.getWebSockets()) {
      const { sent, acked } = socket.deserializeAttachment() as Reading;
      // One that is still storing a page gets this with the next, or it would skip what is between.
      if (sent === acked) this.sendPage(socket, sent, false);
    }
    return reply(204);
  }

  /** A reader stored everything up to `after`: that can go, and the next page may come. */
  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const { sent, acked } = socket.deserializeAttachment() as Reading;
    let after: unknown;
    try {
      after = (JSON.parse(String(message)) as { after?: unknown } | null)?.after;
    } catch {
      // Refused below.
    }
    if (!Number.isSafeInteger(after) || (after as number) < acked || (after as number) > sent)
      return socket.close(1008, "invalid");
    if (!this.exists()) return socket.close(4000, "dropped");
    this.storage.sql.exec("DELETE FROM items WHERE seq <= ?", after);
    this.sendPage(socket, after as number, false);
  }

  /** An empty mailbox is kept for two weeks after its reader was last here. */
  async webSocketClose(): Promise<void> {
    if (this.exists()) await this.storage.put("readAt", Date.now());
  }

  /** Mail nobody fetched goes after two weeks, and so does a mailbox nobody reads. */
  async alarm(): Promise<void> {
    if (!this.exists()) return;
    const { sql } = this.storage;
    const now = Date.now();
    sql.exec("DELETE FROM items WHERE created_at <= ?", now - TTL_MS);
    const { oldest } = sql
      .exec<{ oldest: number | null }>("SELECT MIN(created_at) AS oldest FROM items")
      .one();
    const readAt =
      this.state.getWebSockets().length > 0
        ? now
        : ((await this.storage.get<number>("readAt")) ?? 0);
    const until = Math.max(oldest ?? 0, readAt) + TTL_MS;
    if (until <= now) await this.storage.deleteAll();
    else await this.storage.setAlarm(oldest === null ? until : oldest + TTL_MS);
  }

  private sendPage(socket: WebSocket, after: number, evenEmpty: boolean): void {
    const rows = this.storage.sql.exec<{ seq: number; sealed: string }>(
      "SELECT seq, sealed FROM items WHERE seq > ? ORDER BY seq LIMIT ?",
      after,
      PAGE,
    );
    const items: Array<{ seq: number; sealed: string }> = [];
    let chars = 0;
    for (const row of rows) {
      chars += row.sealed.length;
      if (items.length > 0 && chars > PAGE_CHARS) break;
      items.push({ seq: row.seq, sealed: row.sealed });
    }
    socket.serializeAttachment({
      sent: items.at(-1)?.seq ?? after,
      acked: after,
    } satisfies Reading);
    if (items.length > 0 || evenEmpty) socket.send(JSON.stringify({ items }));
  }

  private exists(): boolean {
    return (
      this.storage.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'items'").toArray().length > 0
    );
  }
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isToken = (token: unknown): token is string =>
  typeof token === "string" && token.length >= 32 && token.length <= 128;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const base = env.KEY ? `/${env.KEY}` : "";
    if (url.pathname === "/" && request.method === "GET")
      return new Response("Chief of Staff mail relay");
    const action = url.pathname.startsWith(`${base}/`)
      ? /^\/api\/ally-mail\/(listen|send|drop)$/.exec(url.pathname.slice(base.length))?.[1]
      : undefined;
    if (action === undefined) return refuse(404, "not_found");
    if (request.method !== (action === "listen" ? "GET" : "POST"))
      return refuse(405, "method_not_allowed");
    const caller = request.headers.get("cf-connecting-ip") ?? "unknown";
    const limit = action === "listen" ? env.LISTEN_LIMIT : env.LIMIT;
    if (!(await limit.limit({ key: caller })).success) return refuse(429, "too_many");
    const ask = (mailbox: string, path: string, init?: RequestInit) =>
      env.MAILBOX.get(env.MAILBOX.idFromName(mailbox)).fetch(`https://mailbox${path}`, init);

    if (action === "listen") {
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket")
        return refuse(426, "websocket_only");
      const token = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
      const after = Number(url.searchParams.get("after") ?? "0");
      if (!isToken(token) || !Number.isSafeInteger(after) || after < 0)
        return refuse(400, "invalid");
      return ask(await mailboxOf(token), `/listen?after=${after}`, {
        headers: { upgrade: "websocket" },
      });
    }

    // A body that does not say its size, or is packed smaller than it is, is not from the app.
    if (request.headers.has("content-encoding")) return refuse(415, "encoded");
    const size = Number(request.headers.get("content-length") ?? Number.NaN);
    if (!(size <= MAX_BODY_BYTES)) return refuse(413, "too_large");
    const body = await readBody(request);
    if (body === null) return refuse(400, "invalid");
    if (action === "drop")
      return isToken(body.token)
        ? ask(await mailboxOf(body.token), "/drop", { method: "POST" })
        : refuse(400, "invalid");
    const { to, sealed } = body;
    if (typeof to !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(to)) return refuse(400, "invalid");
    if (typeof sealed !== "string" || sealed === "") return refuse(400, "invalid");
    if (sealed.length > MAX_SEALED_CHARS) return refuse(413, "too_large");
    return ask(to, "/send", { method: "POST", body: sealed });
  },
};
