/**
 * The mailbox relay this server runs itself, for allies who can reach it (the same tailnet, or an
 * https address). It speaks the protocol of `infra/ally-relay`, but only keeps mail for the
 * mailboxes of its own links: to anyone else it answers that there is no such mailbox.
 */
import {
  ALLY_MAILBOX_MAX_ITEMS,
  ALLY_MAIL_ROUTE_PREFIX,
  AllyMailDropRequest,
  AllyMailSendRequest,
  AllyMailTakeRequest,
} from "@t3tools/contracts";
import * as ByteSize from "effect/ByteSize";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as SqlClient from "effect/sql/SqlClient";

import * as AllySeal from "./allySeal.ts";

const MAX_WAIT_MS = 25_000;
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
    /** Deletes what was read up to `after`, then waits up to `waitMs` for the next items. */
    readonly take: (
      token: string,
      after: number,
      waitMs: number,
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

  // ponytail: swept on start only; a relay that runs for months can hold older mail until then.
  const oldest = DateTime.formatIso(DateTime.subtract(yield* DateTime.now, { days: 14 }));
  yield* sql`DELETE FROM ally_mail_items WHERE created_at < ${oldest}`;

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
    const [held] = yield* sql<{ count: number }>`
      SELECT COUNT(*) AS "count" FROM ally_mail_items WHERE mailbox = ${to}
    `.pipe(Effect.orDie);
    if ((held?.count ?? 0) >= ALLY_MAILBOX_MAX_ITEMS)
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
    waitMs,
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
    if (waiting.length > 0 || waitMs <= 0) return waiting;
    yield* Stream.fromSubscription(subscription).pipe(
      Stream.filter((arrived) => arrived === mailbox),
      Stream.take(1),
      Stream.runDrain,
      Effect.timeoutOption(Duration.millis(Math.min(waitMs, MAX_WAIT_MS))),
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

const route = <A, R>(
  name: "send" | "take" | "drop",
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
      route("take", AllyMailTakeRequest, ({ token, after, waitMs }) =>
        mail
          .take(token, after, waitMs ?? 0)
          .pipe(
            Effect.flatMap((items) =>
              HttpServerResponse.json({ items }, NO_STORE).pipe(Effect.orDie),
            ),
          ),
      ),
      route("drop", AllyMailDropRequest, ({ token }) =>
        mail.drop(token).pipe(Effect.andThen(done)),
      ),
    ),
  ),
);
