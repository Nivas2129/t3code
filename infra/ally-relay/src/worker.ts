/// <reference types="@cloudflare/workers-types" />
// oxlint-disable effecttsgo/global-date -- a Worker has no Effect runtime.
/**
 * Mailboxes for Chief of Staff apps that cannot reach each other. It stores sealed strings until
 * their reader has them. A take answers at once: a held request would bill its object all day, so
 * the app paces itself. The wire format is `AllyMail*` in `packages/contracts/src/ally.ts`.
 */
const MAX_BODY_BYTES = 128 * 1024;
const MAX_SEALED_CHARS = 98_304;
const MAX_ITEMS = 500;
const PAGE = 50;
const TTL_MS = 14 * 24 * 60 * 60 * 1000;
const SENDS_PER_MINUTE = 120;

interface Env {
  readonly MAILBOX: DurableObjectNamespace;
  readonly LIMIT: RateLimit;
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
  private readonly storage: DurableObjectStorage;
  // ponytail: forgotten when the object sleeps, which it does only when nobody writes to it.
  private sends: ReadonlyArray<number> = [];

  constructor(state: DurableObjectState) {
    this.storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    const { sql } = this.storage;
    const body = await request.json<{ sealed: string; after: number }>();
    const now = Date.now();
    switch (new URL(request.url).pathname) {
      case "/send": {
        // Only its reader opens a mailbox, or a stranger could fill as many as they can name.
        if (!this.exists()) return refuse(404, "unknown_mailbox");
        this.sends = this.sends.filter((at) => at > now - 60_000);
        if (this.sends.length >= SENDS_PER_MINUTE) return refuse(429, "too_many");
        this.sends = [...this.sends, now];
        const { held } = sql.exec<{ held: number }>("SELECT COUNT(*) AS held FROM items").one();
        if (held >= MAX_ITEMS) return refuse(429, "mailbox_full");
        sql.exec("INSERT INTO items (sealed, created_at) VALUES (?, ?)", body.sealed, now);
        return reply(204);
      }
      case "/take": {
        if (!this.exists()) {
          // AUTOINCREMENT: a reader acknowledges by number, so a number must never come back. One
          // that was cleaned up starts again after what its reader has seen.
          sql.exec(
            "CREATE TABLE items (seq INTEGER PRIMARY KEY AUTOINCREMENT, sealed TEXT NOT NULL, created_at INTEGER NOT NULL)",
          );
          sql.exec(
            "INSERT INTO items (seq, sealed, created_at) VALUES (?, '', ?)",
            body.after,
            now,
          );
          await this.storage.setAlarm(now + TTL_MS);
        }
        sql.exec("DELETE FROM items WHERE seq <= ?", body.after);
        const items = sql
          .exec(
            "SELECT seq, sealed FROM items WHERE seq > ? ORDER BY seq LIMIT ?",
            body.after,
            PAGE,
          )
          .toArray();
        return reply(200, { items });
      }
      default:
        await this.storage.deleteAlarm();
        await this.storage.deleteAll();
        return reply(204);
    }
  }

  /** Mail nobody fetched goes after two weeks, and so does an empty mailbox until its next reader. */
  async alarm(): Promise<void> {
    if (!this.exists()) return;
    const { sql } = this.storage;
    sql.exec("DELETE FROM items WHERE created_at <= ?", Date.now() - TTL_MS);
    const { oldest } = sql
      .exec<{ oldest: number | null }>("SELECT MIN(created_at) AS oldest FROM items")
      .one();
    if (oldest === null) await this.storage.deleteAll();
    else await this.storage.setAlarm(oldest + TTL_MS);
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/" && request.method === "GET")
      return new Response("Chief of Staff mail relay");
    const action = /^\/api\/ally-mail\/(send|take|drop)$/.exec(pathname)?.[1];
    if (action === undefined) return refuse(404, "not_found");
    if (request.method !== "POST") return refuse(405, "method_not_allowed");
    const caller = request.headers.get("cf-connecting-ip") ?? "unknown";
    if (!(await env.LIMIT.limit({ key: caller })).success) return refuse(429, "too_many");
    // A body that does not say its size, or is packed smaller than it is, is not from the app.
    if (request.headers.has("content-encoding")) return refuse(415, "encoded");
    const size = Number(request.headers.get("content-length") ?? Number.NaN);
    if (!(size <= MAX_BODY_BYTES)) return refuse(413, "too_large");
    const body = await readBody(request);
    if (body === null) return refuse(400, "invalid");

    const { to, sealed, token, after = 0 } = body;
    let mailbox: string;
    if (action === "send") {
      if (typeof to !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(to)) return refuse(400, "invalid");
      if (typeof sealed !== "string" || sealed === "") return refuse(400, "invalid");
      if (sealed.length > MAX_SEALED_CHARS) return refuse(413, "too_large");
      mailbox = to;
    } else {
      if (typeof token !== "string" || token.length < 32 || token.length > 128)
        return refuse(400, "invalid");
      if (!Number.isSafeInteger(after) || (after as number) < 0) return refuse(400, "invalid");
      mailbox = await mailboxOf(token);
    }
    return env.MAILBOX.get(env.MAILBOX.idFromName(mailbox)).fetch(`https://mailbox/${action}`, {
      method: "POST",
      body: JSON.stringify({ sealed, after }),
    });
  },
};
