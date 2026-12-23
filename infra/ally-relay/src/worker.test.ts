import * as NodeSqlite from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import worker, { mailboxOf, MailboxObject } from "./worker.ts";

const TOKEN = "t".repeat(43);
const DAY = 24 * 60 * 60 * 1000;
let alarms: Array<number>;
let objects: Map<string, MailboxObject>;
let allowed: boolean;

/** One reader's connection, as far as the relay uses it. */
class Listener {
  readonly pages: Array<ReadonlyArray<{ seq: number; sealed: string }>> = [];
  closed: number | undefined;
  private attachment: unknown;
  send(text: string) {
    this.pages.push((JSON.parse(text) as { items: [] }).items);
  }
  close(code: number) {
    this.closed = code;
  }
  serializeAttachment(value: unknown) {
    this.attachment = structuredClone(value);
  }
  deserializeAttachment() {
    return this.attachment;
  }
}

/** A Durable Object's state, as far as the relay uses it, on SQLite in memory. */
function makeObject(): MailboxObject {
  let db = new NodeSqlite.DatabaseSync(":memory:");
  const values = new Map<string, unknown>();
  const listeners: Array<Listener> = [];
  const storage = {
    sql: {
      exec: (query: string, ...bindings: Array<string | number>) => {
        const rows = db.prepare(query).all(...bindings);
        return { one: () => rows[0], toArray: () => rows, [Symbol.iterator]: () => rows.values() };
      },
    },
    get: async (key: string) => values.get(key),
    put: async (key: string, value: unknown) => void values.set(key, value),
    setAlarm: async (at: number) => void alarms.push(at),
    deleteAlarm: async () => undefined,
    deleteAll: async () => {
      values.clear();
      db = new NodeSqlite.DatabaseSync(":memory:");
    },
  };
  return new MailboxObject({
    storage,
    acceptWebSocket: (listener: Listener) => void listeners.push(listener),
    getWebSockets: () => listeners.filter(({ closed }) => closed === undefined),
  } as unknown as DurableObjectState);
}

const objectOf = (name: string) => {
  const object = objects.get(name) ?? makeObject();
  objects.set(name, object);
  return object;
};
const env = {
  MAILBOX: {
    idFromName: (name: string) => name,
    get: (name: string) => ({
      fetch: (url: string, init: RequestInit) => objectOf(name).fetch(new Request(url, init)),
    }),
  } as unknown as DurableObjectNamespace,
  LIMIT: { limit: async () => ({ success: allowed }) },
  LISTEN_LIMIT: { limit: async () => ({ success: allowed }) },
};

const post = (action: string, body: unknown, headers: Record<string, string> = {}, base = "") => {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return worker.fetch(
    new Request(`https://relay.test${base}/api/ally-mail/${action}`, {
      method: "POST",
      body: text,
      headers: { "content-length": String(text.length), ...headers },
    }),
    env,
  );
};
/** Node has no WebSocketPair, so a test's reader starts behind the upgrade. */
const listen = async (after: number, token = TOKEN) => {
  const listener = new Listener();
  await objectOf(await mailboxOf(token)).listen(listener as unknown as WebSocket, after);
  return listener;
};
const stored = async (listener: Listener, after: unknown) =>
  objectOf(await mailboxOf(TOKEN)).webSocketMessage(
    listener as unknown as WebSocket,
    JSON.stringify({ after }),
  );

beforeEach(() => {
  alarms = [];
  objects = new Map();
  allowed = true;
});
afterEach(() => void vi.useRealTimers());

it("pushes mail at once, a page at a time, and keeps it until its reader has stored it", async () => {
  const to = await mailboxOf(TOKEN);
  const first = await listen(0);
  expect(first.pages).toEqual([[]]);
  for (const sealed of ["a", "b", "c"])
    expect((await post("send", { to, sealed })).status).toBe(204);
  // The others wait for the first, or a reader that stops now would never see them.
  expect(first.pages.slice(1)).toEqual([[{ seq: 1, sealed: "a" }]]);
  await stored(first, 1);
  const rest = [
    { seq: 2, sealed: "b" },
    { seq: 3, sealed: "c" },
  ];
  expect(first.pages.at(-1)).toEqual(rest);
  // It never said that it stored these.
  const second = await listen(1);
  expect(second.pages).toEqual([rest]);
  await stored(second, 4);
  expect(second.closed).toBe(1008);

  const third = await listen(3);
  await post("send", { to, sealed: "d" });
  expect(third.pages).toEqual([[], [{ seq: 4, sealed: "d" }]]);
  expect((await listen(0, "u".repeat(43))).pages).toEqual([[]]);

  expect((await post("drop", { token: TOKEN })).status).toBe(204);
  expect(third.closed).toBe(4000);
  expect((await post("send", { to, sealed: "e" })).status).toBe(404);
});

it("keeps a mailbox while someone reads it, and numbers on after it was cleaned up", async () => {
  vi.useFakeTimers();
  const to = await mailboxOf(TOKEN);
  expect((await post("send", { to, sealed: "a" })).status).toBe(404);
  const reader = await listen(7);
  vi.advanceTimersByTime(15 * DAY);
  await objectOf(to).alarm();
  await objectOf(to).webSocketClose();
  reader.close(1000);
  // Its app is off for the night, and it was last here a moment ago.
  await objectOf(to).alarm();
  expect((await post("send", { to, sealed: "a" })).status).toBe(204);
  vi.advanceTimersByTime(15 * DAY);
  await objectOf(to).alarm();
  expect((await post("send", { to, sealed: "b" })).status).toBe(404);
  const back = await listen(8);
  await post("send", { to, sealed: "b" });
  expect(back.pages).toEqual([[], [{ seq: 9, sealed: "b" }]]);
});

it("drops the oldest connection when a reader left too many behind", async () => {
  const readers = [];
  for (let index = 0; index < 5; index++) readers.push(await listen(0));
  expect(readers.map(({ closed }) => closed)).toEqual([4000, ...Array(4).fill(undefined)]);
});

it("refuses what is malformed, too large or too much", async () => {
  const to = await mailboxOf(TOKEN);
  await listen(0);
  expect((await post("send", { to, sealed: "a" }, { "content-encoding": "gzip" })).status).toBe(
    415,
  );
  expect((await post("send", { to: "short", sealed: "a" })).status).toBe(400);
  expect((await post("send", { to, sealed: "" })).status).toBe(400);
  expect((await post("send", "not json")).status).toBe(400);
  expect((await post("drop", { token: "short" })).status).toBe(400);
  expect((await post("send", { to, sealed: "a".repeat(98_305) })).status).toBe(413);
  expect((await post("send", { to, sealed: "a" }, { "content-length": "999999" })).status).toBe(
    413,
  );
  expect((await post("nothing", {})).status).toBe(404);
  const get = async (headers: Record<string, string>, query = "") =>
    (
      await worker.fetch(
        new Request(`https://relay.test/api/ally-mail/listen${query}`, { headers }),
        env,
      )
    ).status;
  const authorization = `Bearer ${TOKEN}`;
  expect(await get({ authorization })).toBe(426);
  expect(await get({ upgrade: "websocket" })).toBe(400);
  expect(await get({ upgrade: "websocket", authorization: "Bearer short" })).toBe(400);
  expect(await get({ upgrade: "websocket", authorization }, "?after=-1")).toBe(400);

  const statuses: Array<number> = [];
  for (let index = 0; index < 121; index++)
    statuses.push((await post("send", { to, sealed: "a" })).status);
  expect(statuses.filter((status) => status === 204)).toHaveLength(120);
  expect(statuses.at(-1)).toBe(429);
  allowed = false;
  expect((await post("send", { to, sealed: "a" })).status).toBe(429);
});

it("holds a few megabytes for one mailbox", async () => {
  const to = await mailboxOf(TOKEN);
  await listen(0);
  const statuses: Array<number> = [];
  for (let index = 0; index < 60; index++)
    statuses.push((await post("send", { to, sealed: "a".repeat(98_304) })).status);
  expect(statuses.filter((status) => status === 204)).toHaveLength(42);
});

it("answers only under its key when it has one", async () => {
  const to = await mailboxOf(TOKEN);
  await listen(0);
  Object.assign(env, { KEY: "k3y" });
  try {
    expect((await post("send", { to, sealed: "a" })).status).toBe(404);
    expect((await post("send", { to, sealed: "a" }, {}, "/other")).status).toBe(404);
    expect((await post("send", { to, sealed: "a" }, {}, "/k3y")).status).toBe(204);
  } finally {
    Object.assign(env, { KEY: undefined });
  }
});
