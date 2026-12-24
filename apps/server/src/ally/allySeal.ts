/**
 * Sealed with X25519 between two long-term keys, so an envelope that opens also proves who wrote it.
 * Its mailbox and the writer's key, byte for byte, are part of the key: it cannot be sent back to
 * its writer, moved to another link, or be given a different spelling of the same writer.
 */
// ponytail: no forward secrecy; add ratcheting if links ever carry more than work messages.
import { ALLY_MESSAGE_MAX_CHARS } from "@t3tools/contracts/ally";
import * as Aead from "effect/crypto/Aead";
import * as Digest from "effect/crypto/Digest";
import * as Kdf from "effect/crypto/Kdf";
import * as KeyAgreement from "effect/crypto/KeyAgreement";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const NO_SALT = new Uint8Array(0);
const utf8 = (text: string) => new TextEncoder().encode(text);

const Name = Schema.String.check(Schema.isMaxLength(200));
/** It is written into the chief's prompt, so it can be nothing but an id. */
const Id = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,64}$/));

export const AllyEnvelope = Schema.Union([
  /** Uses an invite: proves the secret, and says who came and where to write to them. */
  Schema.Struct({
    type: Schema.Literal("hello"),
    secret: Schema.String.check(Schema.isMaxLength(128)),
    name: Name,
    character: Name,
    mailbox: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/)),
  }),
  Schema.Struct({ type: Schema.Literal("welcome"), name: Name, character: Name }),
  Schema.Struct({
    type: Schema.Literal("message"),
    id: Id,
    author: Schema.Literals(["person", "chief"]),
    text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(ALLY_MESSAGE_MAX_CHARS)),
    replyTo: Schema.NullOr(Id),
  }),
  Schema.Struct({ type: Schema.Literal("received"), id: Id }),
  Schema.Struct({ type: Schema.Literal("bye") }),
]);
export type AllyEnvelope = typeof AllyEnvelope.Type;

const EnvelopeJson = Schema.fromJsonString(AllyEnvelope);
export const encodeEnvelope = Schema.encodeEffect(EnvelopeJson);
export const decodeEnvelope = Schema.decodeEffect(EnvelopeJson);

export class AllySealError extends Schema.TaggedError<AllySealError>()("AllySealError", {
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return "This message was not written for this link.";
  }
}

const isSealError = Schema.is(AllySealError);

const decodeBytes = (text: string, length?: number) => {
  const bytes = Result.getOrUndefined(Base64Url.decode(text));
  return bytes === undefined || (length !== undefined && bytes.length !== length)
    ? Effect.fail(new AllySealError({}))
    : Effect.succeed(bytes);
};

/** The public half of the identity in `secret`, as it goes into an invite. */
export const publicKeyOf = Effect.fn("allySeal.publicKeyOf")(function* (secret: Uint8Array) {
  const agreement = yield* KeyAgreement.KeyAgreement;
  const privateKey = yield* KeyAgreement.privateKey(KeyAgreement.x25519, secret);
  return Base64Url.encode(yield* KeyAgreement.toBytes(yield* agreement.publicKeyOf(privateKey)));
});

/** The mailbox a token opens. Knowing the id only lets someone write to it. */
export const mailboxOf = Effect.fn("allySeal.mailboxOf")(function* (token: string) {
  const digest = yield* Digest.Digest;
  return Base64Url.encode(yield* digest.digest(Digest.sha256, utf8(token)));
});

/** Each link reads its own mailbox, so a relay cannot tell that two links are one person's. */
export const mailboxToken = Effect.fn("allySeal.mailboxToken")(function* (
  secret: Uint8Array,
  allyId: string,
) {
  const kdf = yield* Kdf.Kdf;
  return Base64Url.encode(
    yield* kdf.derive(Kdf.hkdfSha256, secret, {
      salt: NO_SALT,
      info: utf8(`chief-ally/v1/mailbox/${allyId}`),
      length: KEY_BYTES,
    }),
  );
});

const keyFor = Effect.fn("allySeal.keyFor")(function* (
  secret: Uint8Array,
  theirs: Uint8Array,
  mailbox: string,
  from: Uint8Array,
) {
  const agreement = yield* KeyAgreement.KeyAgreement;
  const kdf = yield* Kdf.Kdf;
  const shared = yield* agreement.deriveSharedSecret(
    yield* KeyAgreement.privateKey(KeyAgreement.x25519, secret),
    yield* KeyAgreement.publicKey(KeyAgreement.x25519, theirs),
  );
  return yield* Aead.key(
    Aead.aes256Gcm,
    yield* kdf.derive(Kdf.hkdfSha256, shared, {
      salt: NO_SALT,
      info: utf8(`chief-ally/v1/seal/${mailbox}/${Base64Url.encode(from)}`),
      length: KEY_BYTES,
    }),
  );
});

/** `writer public key | nonce | ciphertext`, for the owner of `theirKey` who reads `mailbox`. */
export const seal = Effect.fn("allySeal.seal")(function* (input: {
  readonly secret: Uint8Array;
  readonly theirKey: string;
  readonly mailbox: string;
  readonly envelope: AllyEnvelope;
}) {
  const aead = yield* Aead.Aead;
  const random = yield* SecureRandom.SecureRandom;
  const own = yield* decodeBytes(yield* publicKeyOf(input.secret), KEY_BYTES);
  const key = yield* keyFor(
    input.secret,
    yield* decodeBytes(input.theirKey, KEY_BYTES),
    input.mailbox,
    own,
  );
  const nonce = yield* random.randomBytes(NONCE_BYTES);
  const ciphertext = yield* aead.encrypt(key, utf8(yield* encodeEnvelope(input.envelope)), {
    nonce,
    aad: utf8(input.mailbox),
  });
  const sealed = new Uint8Array(KEY_BYTES + NONCE_BYTES + ciphertext.length);
  sealed.set(own, 0);
  sealed.set(nonce, KEY_BYTES);
  sealed.set(ciphertext, KEY_BYTES + NONCE_BYTES);
  return Base64Url.encode(sealed);
});

/** The envelope and the key that wrote it. The caller decides whether that key belongs here. */
export const open = Effect.fn("allySeal.open")(
  function* (input: {
    readonly secret: Uint8Array;
    readonly mailbox: string;
    readonly sealed: string;
  }) {
    const aead = yield* Aead.Aead;
    const bytes = yield* decodeBytes(input.sealed);
    if (bytes.length <= KEY_BYTES + NONCE_BYTES) return yield* new AllySealError({});
    const from = bytes.slice(0, KEY_BYTES);
    const key = yield* keyFor(input.secret, from, input.mailbox, from);
    const plain = yield* aead.decrypt(key, bytes.slice(KEY_BYTES + NONCE_BYTES), {
      nonce: bytes.slice(KEY_BYTES, KEY_BYTES + NONCE_BYTES),
      aad: utf8(input.mailbox),
    });
    return {
      from: Base64Url.encode(from),
      envelope: yield* decodeEnvelope(new TextDecoder().decode(plain)),
    };
  },
  Effect.mapError((cause) => (isSealError(cause) ? cause : new AllySealError({ cause }))),
);

const INVITE_PREFIX = "chief-invite-";
/** What an invite code carries. The secret works once; the key pins who the joiner talks to. */
export const AllyInvite = Schema.Struct({
  relayUrl: Schema.String.check(Schema.isMaxLength(500)),
  key: Schema.String.check(Schema.isMaxLength(64)),
  mailbox: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/)),
  secret: Schema.String.check(Schema.isMaxLength(128)),
  name: Name,
  character: Name,
  expiresAt: Schema.Finite,
});
export type AllyInvite = typeof AllyInvite.Type;
const InviteJson = Schema.fromJsonString(AllyInvite);

const encodeInviteJson = Schema.encodeEffect(InviteJson);
const decodeInviteJson = Schema.decodeEffect(InviteJson);

export const encodeInvite = (invite: AllyInvite) =>
  encodeInviteJson(invite).pipe(Effect.map((json) => `${INVITE_PREFIX}${Base64Url.encode(json)}`));

/** Finds the code in whatever was pasted, such as a whole chat message. */
export const decodeInvite = Effect.fn("allySeal.decodeInvite")(
  function* (pasted: string) {
    const code = /chief-invite-([A-Za-z0-9_-]+)/.exec(pasted)?.[1];
    if (code === undefined) return yield* new AllySealError({});
    const json = new TextDecoder().decode(yield* decodeBytes(code));
    // Without the reason, which would quote the invite's secret.
    const invite = Option.getOrUndefined(yield* Effect.option(decodeInviteJson(json)));
    return invite ?? (yield* new AllySealError({}));
  },
  Effect.mapError((cause) => (isSealError(cause) ? cause : new AllySealError({ cause }))),
);
