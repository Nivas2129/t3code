import { expect, it } from "vite-plus/test";

import { readInvite } from "./invite";

it("reads who an invite is from, wherever it was pasted from", () => {
  const json =
    '{"name":"Zoë","character":"nami","relayUrl":"https://mail.example.dev","secret":"s"}';
  const code = btoa(String.fromCharCode(...new TextEncoder().encode(json)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  expect(readInvite(`use this: chief-invite-${code}\nbye`)).toEqual({
    name: "Zoë",
    character: "nami",
    relay: "mail.example.dev",
  });
  expect(readInvite(`chief-invite-${code.slice(0, 40)}`)).toBeNull();
  expect(readInvite("hello")).toBeNull();
});
