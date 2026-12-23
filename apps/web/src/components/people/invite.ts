import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const Invite = Schema.fromJsonString(
  Schema.Struct({ name: Schema.String, character: Schema.String, relayUrl: Schema.String }),
);
const decode = Schema.decodeUnknownOption(Invite);

/** Who a pasted invite is from, before it is used. The server checks the code itself. */
export function readInvite(pasted: string) {
  const code = /chief-invite-([A-Za-z0-9_-]+)/.exec(pasted)?.[1];
  if (code === undefined) return null;
  try {
    const bytes = Uint8Array.from(
      atob(code.replaceAll("-", "+").replaceAll("_", "/")),
      (character) => character.charCodeAt(0),
    );
    const invite = Option.getOrNull(decode(new TextDecoder().decode(bytes)));
    return invite === null
      ? null
      : {
          name: invite.name.slice(0, 40),
          character: invite.character,
          relay: URL.parse(invite.relayUrl)?.host ?? invite.relayUrl,
        };
  } catch {
    return null;
  }
}
