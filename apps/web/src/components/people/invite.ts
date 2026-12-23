import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const Invite = Schema.fromJsonString(
  Schema.Struct({ name: Schema.String, character: Schema.String, relayUrl: Schema.String }),
);
const decode = Schema.decodeUnknownOption(Invite);

const relayHost = (url: string) =>
  URL.parse(/^[a-z]+:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`)?.host ?? "?";

/** Who a pasted invite is from, before it is used. The server checks the code itself. */
export function readInvite(pasted: string) {
  const code = /chief-invite-([A-Za-z0-9_-]+)/.exec(pasted)?.[1];
  if (code === undefined) return null;
  try {
    // Read the way the server reads it, so the host shown is the host that gets used.
    const bytes = Uint8Array.from(
      atob(code.replaceAll("-", "+").replaceAll("_", "/")),
      (character) => character.charCodeAt(0),
    );
    const invite = Option.getOrNull(decode(new TextDecoder().decode(bytes)));
    return invite === null
      ? null
      : {
          name: invite.name.replace(/\p{C}/gu, "").slice(0, 40),
          character: invite.character,
          relay: relayHost(invite.relayUrl),
        };
  } catch {
    return null;
  }
}
