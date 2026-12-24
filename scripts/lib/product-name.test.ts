import { assert, describe, it } from "vite-plus/test";

import { renameCatalog, renameProduct } from "./product-name.ts";

describe("product name", () => {
  it("renames the app and leaves what is still T3 Code", () => {
    assert.equal(renameProduct("Restart T3 Code."), "Restart Chief of Staff.");
    for (const kept of [
      "Written by T3 Code: runs the desktop app's bundled t3 CLI.",
      'V1 = ["T3 Code (Alpha)"]',
      "Use T3 Code on your phone",
      "Use your T3 Code setup",
      "Your agent accounts, default model and favorites. T3 Code stays as it is.",
      "2 chats are still working in T3 Code, so they stayed there.",
      '{ codex: "Codex", t3code: "T3 Code" }',
      'const CODEX_CLIENT_NAME = "T3 Code";',
    ])
      assert.equal(renameProduct(kept), kept);
  });

  it("renames translations under both keys, following the English text", () => {
    const key = (message: unknown) => `key:${JSON.stringify(message)}`;
    const english = {
      [key("Restart T3 Code")]: "Restart T3 Code",
      "with-context": "T3 Code server",
      star: "Enjoying T3 Code?",
      nameless: "Sign in below",
    };
    const german = {
      [key("Restart T3 Code")]: "T3 Code neu starten",
      "with-context": "T3 Code-Server",
      star: "Gefällt dir T3 Code?",
      nameless: "Für T3 Code anmelden",
    };
    assert.deepEqual(renameCatalog(german, english, key), {
      [key("Restart T3 Code")]: "Chief of Staff neu starten",
      [key("Restart Chief of Staff")]: "Chief of Staff neu starten",
      "with-context": "Chief of Staff-Server",
      star: "Gefällt dir T3 Code?",
      nameless: "Für Chief of Staff anmelden",
    });
  });
});
