import * as NodeSqlite from "node:sqlite";
import { beforeEach, expect, it } from "vite-plus/test";

import worker, { mailboxOf, MailboxObject } from "./worker.ts";

const TOKEN = "t".repeat(43);
let alarms: Array<number>;
let objects: Map<string, MailboxObject>;
let allowed: boolean;

/** A Durable Object's storage, as far as the relay uses it, on SQLite in memory. */
function makeObject(): MailboxObject {
  let db = new NodeSqlite.DatabaseSync(":memory:");
  let alarm: number | null = null;
  const storage = {
    sql: {
      exec: (query: string, ...values: Array<string | number>) => {
        const rows = db.prepare(query).all(...values);
        return { one: () => rows[0], toArray: () => rows };
      },
    },
    getAlarm: async () => alarm,
    setAlarm: async (at: number) => void alarms.push((alarm = at)),
    deleteAlarm: async () => void (alarm = null),
    deleteAll: async () => void (db = new NodeSqlite.DatabaseSync(":memory:")),
  };
  return new MailboxObject({ storage } as unknown as DurableObjectState);
}

const env = {
  MAILBOX: {
    idFromName: (name: string) => name,
    get: (name: string) => {
      const object = objects.get(name) ?? makeObject();
      objects.set(name, object);
      return { fetch: (url: string, init: RequestInit) => object.fetch(new Request(url, init)) };
    },
  } as unknown as DurableObjectNamespace,
  LIMIT: { limit: async () => ({ success: allowed }) },
};

const post = (action: string, body: unknown, headers: Record<string, string> = {}) => {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return worker.fetch(
    new Request(`https://relay.test/api/ally-mail/${action}`, {
      method: "POST",
      body: text,
      headers: { "content-length": String(text.length), ...headers },
    }),
    env,
  );
};
const take = async (after: number, token = TOKEN) =>
  (await (await post("take", { token, after })).json<{ items: Array<{ seq: number }> }>()).items;

beforeEach(() => {
  alarms = [];
  objects = new Map();
  allowed = true;
});

it("keeps mail in order until its reader acknowledges it, and never reuses a number", async () => {
  const to = await mailboxOf(TOKEN);
  expect(await take(0)).toEqual([]);
  for (const sealed of ["a", "b"]) expect((await post("send", { to, sealed })).status).toBe(204);
  expect(await take(0)).toEqual([
    { seq: 1, sealed: "a" },
    { seq: 2, sealed: "b" },
  ]);
  expect(await take(1)).toEqual([{ seq: 2, sealed: "b" }]);
  expect(await take(2)).toEqual([]);
  await post("send", { to, sealed: "c" });
  expect(await take(2)).toEqual([{ seq: 3, sealed: "c" }]);
  expect(await take(0, "u".repeat(43))).toEqual([]);
  expect(alarms).toHaveLength(2);

  expect((await post("drop", { token: TOKEN })).status).toBe(204);
  expect(await take(0)).toEqual([]);
});

it("only opens a mailbox for its reader, and numbers on after an idle one was cleaned up", async () => {
  const to = await mailboxOf(TOKEN);
  expect((await post("send", { to, sealed: "a" })).status).toBe(404);
  await take(0);
  await objects.get(to)?.alarm();
  expect((await post("send", { to, sealed: "a" })).status).toBe(404);
  expect(await take(7)).toEqual([]);
  expect((await post("send", { to, sealed: "a" })).status).toBe(204);
  expect(await take(7)).toEqual([{ seq: 8, sealed: "a" }]);
});

it("refuses what is malformed, too large or too much", async () => {
  const to = await mailboxOf(TOKEN);
  await take(0);
  expect((await post("send", { to, sealed: "a" }, { "content-encoding": "gzip" })).status).toBe(
    415,
  );
  expect((await post("send", { to: "short", sealed: "a" })).status).toBe(400);
  expect((await post("send", { to, sealed: "" })).status).toBe(400);
  expect((await post("send", "not json")).status).toBe(400);
  expect((await post("take", { token: "short", after: 0 })).status).toBe(400);
  expect((await post("take", { token: TOKEN, after: -1 })).status).toBe(400);
  expect((await post("send", { to, sealed: "a".repeat(98_305) })).status).toBe(413);
  expect((await post("send", { to, sealed: "a" }, { "content-length": "999999" })).status).toBe(
    413,
  );
  expect((await post("nothing", {})).status).toBe(404);

  const statuses: Array<number> = [];
  for (let index = 0; index < 121; index++)
    statuses.push((await post("send", { to, sealed: "a" })).status);
  expect(statuses.filter((status) => status === 204)).toHaveLength(120);
  expect(statuses.at(-1)).toBe(429);
  allowed = false;
  expect((await post("take", { token: TOKEN, after: 0 })).status).toBe(429);
});
