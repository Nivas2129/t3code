/**
 * The mailbox relay this server runs itself, for allies who can reach it (the same tailnet, or an
 * https address). It speaks the protocol of `infra/ally-relay`, but only keeps mail for the
 * mailboxes of its own links: to anyone else it answers that there is no such mailbox.
 */
import {
  ALLY_MAIL_ROUTE_PREFIX,
  ALLY_MAIL_UNKNOWN_MAILBOX_CODE,
  ALLY_MAILBOX_MAX_CHARS,
  ALLY_MAILBOX_MAX_ITEMS,
  AllyMailDropRequest,
  AllyMailPage,
  AllyMailSendRequest,
  AllyMailStored,
  AllyMailToken,
} from "@t3tools/contracts/ally";
import * as ByteSize from "effect/ByteSize";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Socket from "effect/socket/Socket";
import * as SqlClient from "effect/sql/SqlClient";

import * as AllySeal from "./allySeal.ts";

const PAGE = 50;
const BODY_LIMIT = ByteSize.bytes(128 * 1024);

export class AllyMailRefusal extends Schema.TaggedError<AllyMailRefusal>()("AllyMailRefusal", {
  code: Schema.Literals(["unknown_mailbox", "mailbox_full"]),
}) {}

export class AllyMail extends Context.Service<
  AllyMail,
  {
    /** Starts keeping mail for a mailbox. */
    readonly allow: (mailbox: string) => Effect.Effect<void>;
    /** Stops keeping mail for any other mailbox, once what is in it was read or ran out. */
    readonly keepOnly: (mailboxes: ReadonlyArray<string>) => Effect.Effect<void>;
    readonly send: (to: string, sealed: string) => Effect.Effect<void, AllyMailRefusal>;
    /** Deletes what was read up to `after`. The next items, once there are any if it is to `wait`. */
    readonly take: (
      token: string,
      after: number,
      wait: boolean,
    ) => Effect.Effect<
      ReadonlyArray<{ readonly seq: number; readonly sealed: string }>,
      AllyMailRefusal
    >;
    /** Forgets the mailbox and its mail. */
    readonly drop: (token: string) => Effect.Effect<void>;
  }
>()("t3/ally/AllyMail") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const context = yield* Effect.context<Effect.Services<ReturnType<typeof AllySeal.mailboxOf>>>();
  const arrivals = yield* PubSub.sliding<string>(256);
  // A numbered migration would collide with upstream's next ones, so these tables make themselves.
  // AUTOINCREMENT: a reader acknowledges by number, so a number must never come back.
  yield* sql`
    CREATE TABLE IF NOT EXISTS ally_mail_items (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      mailbox TEXT NOT NULL,
      sealed TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;
  yield* sql`CREATE INDEX IF NOT EXISTS ally_mail_items_mailbox ON ally_mail_items (mailbox, seq)`;
  yield* sql`CREATE TABLE IF NOT EXISTS ally_mailboxes (mailbox TEXT PRIMARY KEY)`;

  yield* DateTime.now.pipe(
    Effect.map((now) => DateTime.formatIso(DateTime.subtract(now, { days: 14 }))),
    Effect.flatMap((oldest) => sql`DELETE FROM ally_mail_items WHERE created_at < ${oldest}`),
    Effect.catch((error) => Effect.logWarning("Old ally mail was not deleted", error)),
    Effect.repeat(Schedule.spaced("1 day")),
    Effect.forkScoped,
  );

  const mailboxOf = (token: string) =>
    AllySeal.mailboxOf(token).pipe(Effect.provide(context), Effect.orDie);
  const assertKnown = Effect.fn("AllyMail.assertKnown")(function* (mailbox: string) {
    const rows = yield* sql`SELECT 1 FROM ally_mailboxes WHERE mailbox = ${mailbox}`.pipe(
      Effect.orDie,
    );
    if (rows.length === 0) return yield* new AllyMailRefusal({ code: "unknown_mailbox" });
  });

  const allow: AllyMail["Service"]["allow"] = (mailbox) =>
    sql`INSERT OR IGNORE INTO ally_mailboxes (mailbox) VALUES (${mailbox})`.pipe(
      Effect.asVoid,
      Effect.orDie,
    );

  const keepOnly: AllyMail["Service"]["keepOnly"] = (mailboxes) =>
    sql`
      DELETE FROM ally_mailboxes WHERE NOT ${sql.in("mailbox", mailboxes)}
        AND mailbox NOT IN (SELECT mailbox FROM ally_mail_items)
    `.pipe(Effect.asVoid, Effect.orDie);

  const send: AllyMail["Service"]["send"] = Effect.fn("AllyMail.send")(function* (to, sealed) {
    yield* assertKnown(to);
    const [held] = yield* sql<{ count: number; chars: number }>`
      SELECT COUNT(*) AS "count", COALESCE(SUM(LENGTH(sealed)), 0) AS "chars"
      FROM ally_mail_items WHERE mailbox = ${to}
    `.pipe(Effect.orDie);
    if (
      (held?.count ?? 0) >= ALLY_MAILBOX_MAX_ITEMS ||
      (held?.chars ?? 0) + sealed.length > ALLY_MAILBOX_MAX_CHARS
    )
      return yield* new AllyMailRefusal({ code: "mailbox_full" });
    yield* sql`
      INSERT INTO ally_mail_items (mailbox, sealed, created_at)
      VALUES (${to}, ${sealed}, ${DateTime.formatIso(yield* DateTime.now)})
    `.pipe(Effect.orDie);
    yield* PubSub.publish(arrivals, to);
  });

  const take: AllyMail["Service"]["take"] = Effect.fn("AllyMail.take")(function* (
    token,
    after,
    wait,
  ) {
    const mailbox = yield* mailboxOf(token);
    yield* assertKnown(mailbox);
    yield* sql`DELETE FROM ally_mail_items WHERE mailbox = ${mailbox} AND seq <= ${after}`.pipe(
      Effect.orDie,
    );
    const read = sql<{ seq: number; sealed: string }>`
        SELECT seq, sealed FROM ally_mail_items
        WHERE mailbox = ${mailbox} AND seq > ${after} ORDER BY seq LIMIT ${PAGE}
      `.pipe(Effect.orDie);
    // Listen before reading, so mail that arrives between the two is not missed.
    const subscription = yield* PubSub.subscribe(arrivals);
    const waiting = yield* read;
    if (waiting.length > 0 || !wait) return waiting;
    yield* Stream.fromSubscription(subscription).pipe(
      Stream.filter((arrived) => arrived === mailbox),
      Stream.take(1),
      Stream.runDrain,
    );
    return yield* read;
  }, Effect.scoped);

  const drop: AllyMail["Service"]["drop"] = Effect.fn("AllyMail.drop")(function* (token) {
    const mailbox = yield* mailboxOf(token);
    yield* sql`DELETE FROM ally_mail_items WHERE mailbox = ${mailbox}`.pipe(Effect.orDie);
    yield* sql`DELETE FROM ally_mailboxes WHERE mailbox = ${mailbox}`.pipe(Effect.orDie);
  });

  return AllyMail.of({ allow, keepOnly, send, take, drop });
});

export const layer = Layer.effect(AllyMail, make);

const NO_STORE = { headers: { "cache-control": "no-store" } };
const refuse = (status: number, error: string) =>
  HttpServerResponse.json({ error }, { status, ...NO_STORE });
const refusals = {
  unknown_mailbox: refuse(404, "unknown_mailbox"),
  mailbox_full: refuse(429, "mailbox_full"),
};

const isToken = Schema.is(AllyMailToken);
const encodePage = Schema.encodeEffect(Schema.fromJsonString(AllyMailPage));
const decodeStored = Schema.decodeUnknownEffect(Schema.fromJsonString(AllyMailStored));

/** Gives a reader its mail, page by page, for as long as it listens. */
const serveListener = Effect.fn("AllyMail.serveListener")(function* (
  mail: AllyMail["Service"],
  socket: Socket.Socket,
  token: string,
  from: number,
) {
  const pull = yield* Socket.readerString(socket);
  const { write } = yield* socket.writer;
  const stored = yield* Queue.unbounded<number>();
  const give = Effect.gen(function* () {
    let after = from;
    let items = yield* mail.take(token, after, false);
    while (true) {
      yield* write(yield* encodePage({ items }));
      const last = items.at(-1)?.seq ?? after;
      while (after < last) after = Math.max(after, Math.min(last, yield* Queue.take(stored)));
      items = yield* mail.take(token, after, true);
    }
  }).pipe(
    Effect.catchTags({
      AllyMailRefusal: ({ code }) =>
        write(new Socket.CloseEvent(ALLY_MAIL_UNKNOWN_MAILBOX_CODE, code)),
    }),
  );
  // Read all along, or a reader that leaves while nothing arrives would never be noticed.
  const hear = Effect.gen(function* () {
    while (true)
      for (const frame of yield* pull)
        yield* Queue.offer(stored, (yield* decodeStored(frame)).after);
  });
  yield* Effect.raceFirst(give, hear);
}, Effect.scoped);

const listenRoute = (mail: AllyMail["Service"]) =>
  HttpRouter.add(
    "GET",
    `${ALLY_MAIL_ROUTE_PREFIX}/listen`,
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      if (request.headers.upgrade?.toLowerCase() !== "websocket")
        return yield* refuse(426, "websocket_only");
      const token = /^Bearer (\S+)$/.exec(request.headers.authorization ?? "")?.[1];
      const after = Number(new URL(request.url, "http://relay").searchParams.get("after") ?? "0");
      if (!isToken(token) || !Number.isSafeInteger(after) || after < 0)
        return yield* refuse(400, "invalid");
      yield* serveListener(mail, yield* request.upgrade, token, after).pipe(Effect.ignore);
      return HttpServerResponse.empty();
    }),
  );

const route = <A, R>(
  name: "send" | "drop",
  schema: Schema.Codec<A, unknown>,
  handle: (body: A) => Effect.Effect<HttpServerResponse.HttpServerResponse, AllyMailRefusal, R>,
) =>
  HttpRouter.add(
    "POST",
    `${ALLY_MAIL_ROUTE_PREFIX}/${name}`,
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      if (Number(request.headers["content-length"] ?? "0") > 128 * 1024)
        return yield* refuse(413, "too_large");
      const body = yield* request.json.pipe(
        Effect.provideService(HttpIncomingMessage.MaxBodySize, BODY_LIMIT),
        Effect.flatMap(Schema.decodeUnknownEffect(schema)),
        Effect.option,
      );
      if (body._tag === "None") return yield* refuse(400, "invalid");
      return yield* handle(body.value).pipe(
        Effect.catchTags({ AllyMailRefusal: ({ code }) => refusals[code] }),
      );
    }),
  );

const done = Effect.succeed(HttpServerResponse.empty({ status: 204, ...NO_STORE }));

// Taken once: what is provided to a route's layer is not there when a request comes in.
export const routes = Layer.unwrap(
  Effect.map(AllyMail, (mail) =>
    Layer.mergeAll(
      route("send", AllyMailSendRequest, ({ to, sealed }) =>
        mail.send(to, sealed).pipe(Effect.andThen(done)),
      ),
      listenRoute(mail),
      route("drop", AllyMailDropRequest, ({ token }) =>
        mail.drop(token).pipe(Effect.andThen(done)),
      ),
    ),
  ),
);
