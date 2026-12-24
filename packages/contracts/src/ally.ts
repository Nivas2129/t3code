import * as Schema from "effect/Schema";

/**
 * Someone else whose Chief of Staff can write to this one. The link carries sealed messages and
 * nothing more: an ally cannot read threads, files or status here.
 */
export const AllyId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)).pipe(
  Schema.brand("AllyId"),
);
export type AllyId = typeof AllyId.Type;

export const ALLY_MESSAGE_MAX_CHARS = 12_000;
export const ALLY_NAME_MAX_CHARS = 40;

const AllyName = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(ALLY_NAME_MAX_CHARS));
const AllyText = Schema.Trim.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(ALLY_MESSAGE_MAX_CHARS),
);

/**
 * Why mail to or from an ally is not moving. `their_app_away`: the relay has given up their mailbox,
 * which it does when nobody has read it for two weeks.
 */
export const AllyTrouble = Schema.Literals(["relay_down", "mailbox_full", "their_app_away"]);
export type AllyTrouble = typeof AllyTrouble.Type;

/** How this user appears to their allies. `character` is a crew id. */
export const AllySelf = Schema.Struct({
  name: AllyName,
  character: Schema.String.check(Schema.isMaxLength(40)),
});
export type AllySelf = typeof AllySelf.Type;

export const AllyMessage = Schema.Struct({
  id: Schema.String,
  direction: Schema.Literals(["in", "out"]),
  /** Typed by the person, or written by their Chief of Staff. */
  author: Schema.Literals(["person", "chief"]),
  text: Schema.String,
  replyTo: Schema.NullOr(Schema.String),
  /**
   * Out: `sending` until the relay has it, then `sent`, `delivered` once their app has it.
   * `held` instead, when the chief wrote something the user should see first.
   * In: `checking` whether the chief may take it, else `waiting` for the user, then `handed` to the
   * chief or `read`.
   */
  state: Schema.Literals([
    "held",
    "sending",
    "sent",
    "delivered",
    "failed",
    "checking",
    "waiting",
    "handed",
    "read",
  ]),
  /** Why it is `held`, or was left `waiting` for the user. */
  note: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
});
export type AllyMessage = typeof AllyMessage.Type;

export const Ally = Schema.Struct({
  id: AllyId,
  /** Of earlier links with the same person, whose conversation this one goes on with. */
  formerIds: Schema.Array(AllyId),
  /** Null until an invited person has joined. */
  name: Schema.NullOr(Schema.String),
  character: Schema.NullOr(Schema.String),
  /**
   * `invited`: the code is out. `joining`: we used theirs. `ended`: they left, or, when it never
   * connected, their invite was no longer good.
   */
  status: Schema.Literals(["invited", "joining", "connected", "ended"]),
  relayUrl: Schema.String,
  /** The invite to send them, until someone has used it. It lets one person in. */
  code: Schema.NullOr(Schema.String),
  expiresAt: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  connectedAt: Schema.NullOr(Schema.String),
  lastSeenAt: Schema.NullOr(Schema.String),
  error: Schema.NullOr(AllyTrouble),
  /** Oldest first, the most recent ones only. */
  messages: Schema.Array(AllyMessage),
});
export type Ally = typeof Ally.Type;

export const AllyListInput = Schema.Struct({});
export type AllyListInput = typeof AllyListInput.Type;
export const AllyListResult = Schema.Struct({
  self: Schema.NullOr(AllySelf),
  /** The relay the last invite went through. */
  relayUrl: Schema.NullOr(Schema.String),
  allies: Schema.Array(Ally),
});
export type AllyListResult = typeof AllyListResult.Type;

export const AllyInviteInput = Schema.Struct({ self: AllySelf, relayUrl: Schema.String });
export type AllyInviteInput = typeof AllyInviteInput.Type;
export const AllyInviteResult = Schema.Struct({ allyId: AllyId });
export type AllyInviteResult = typeof AllyInviteResult.Type;

export const AllyJoinInput = Schema.Struct({
  self: AllySelf,
  code: Schema.String.check(Schema.isMaxLength(4_000)),
});
export type AllyJoinInput = typeof AllyJoinInput.Type;
export const AllyJoinResult = Schema.Struct({ allyId: AllyId });
export type AllyJoinResult = typeof AllyJoinResult.Type;

export const AllySendInput = Schema.Struct({
  allyId: AllyId,
  text: AllyText,
  replyTo: Schema.optional(Schema.String),
});
export type AllySendInput = typeof AllySendInput.Type;
export const AllySendResult = Schema.Struct({
  messageId: Schema.String,
  /** Set when it waits for the user's word instead, and why. */
  held: Schema.optionalKey(Schema.String),
});
export type AllySendResult = typeof AllySendResult.Type;

/** What the user does with a message that waits for them, or with one of their chief's that is held. */
export const AllyDecideInput = Schema.Struct({
  allyId: AllyId,
  messageId: Schema.String,
  decision: Schema.Literals(["hand-to-chief", "read", "send", "discard"]),
});
export type AllyDecideInput = typeof AllyDecideInput.Type;

export const AllyRemoveInput = Schema.Struct({ allyId: AllyId });
export type AllyRemoveInput = typeof AllyRemoveInput.Type;
export const AllyDone = Schema.Struct({});
export type AllyDone = typeof AllyDone.Type;

export class AllyError extends Schema.TaggedError<AllyError>()("AllyError", {
  reason: Schema.Literals([
    "bad_code",
    "expired_code",
    "own_code",
    "already_linked",
    "bad_relay",
    "not_found",
    "not_connected",
    "chief_unavailable",
    "storage",
  ]),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

/** By the id of any link with them, so what was opened or quoted before they met again still finds them. */
export const findAlly = <A extends Pick<Ally, "id" | "formerIds">>(
  allies: ReadonlyArray<A>,
  id: string,
): A | undefined =>
  allies.find((ally) => ally.id === id || ally.formerIds.some((former) => former === id));

/** The ally's own words in a message the chief was given; the rest of it is addressed to the chief. */
export const allyWordsIn = (text: string): string | null =>
  /<ally_message [^>]*>\n([\s\S]*)\n<\/ally_message>/.exec(text)?.[1] ?? null;

/**
 * The relay's wire format; `infra/ally-relay` serves the same one. A reader opens a WebSocket at
 * `/listen?after=<seq>` with `Authorization: Bearer <token>`. It gets pages of mail, the first one
 * at once even when it is empty, and answers each page with what it has stored; only then is that
 * deleted and the next page sent.
 */
export const ALLY_MAIL_ROUTE_PREFIX = "/api/ally-mail";
const ALLY_SEALED_MAX_CHARS = 98_304;
export const ALLY_MAILBOX_MAX_ITEMS = 500;
export const ALLY_MAILBOX_MAX_CHARS = 4 * 1024 * 1024;
/** How a relay closes a connection for a mailbox it does not keep. */
export const ALLY_MAIL_UNKNOWN_MAILBOX_CODE = 4404;
export const AllyMailSendRequest = Schema.Struct({
  to: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/)),
  sealed: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(ALLY_SEALED_MAX_CHARS)),
});
export const AllyMailToken = Schema.String.check(Schema.isMinLength(32), Schema.isMaxLength(128));
export const AllyMailPage = Schema.Struct({
  items: Schema.Array(Schema.Struct({ seq: Schema.Int, sealed: Schema.String })),
});
export const AllyMailStored = Schema.Struct({
  after: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export const AllyMailDropRequest = Schema.Struct({ token: AllyMailToken });
export const AllyMailRefused = Schema.Struct({ error: Schema.String });

/** The sender id a chief's message carries when it came from an ally instead of a thread. */
export const ALLY_SENDER_PREFIX = "ally:";
/** Starts the id of that message: the ally's id and their message's id follow. */
export const ALLY_CHIEF_MESSAGE_PREFIX = "server:ally:";
