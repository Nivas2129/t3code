// oxlint-disable effecttsgo/node-builtin-import -- build plugin that runs inside Vite and tsdown, without an Effect runtime.
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";

import type { Plugin } from "vite-plus";

export const PRODUCT_NAME = "Chief of Staff";

/**
 * Names something that really is T3 Code: its phone app, GitHub app, team, repository and downloads,
 * or text both apps look for on disk.
 */
const STILL_T3_CODE = [
  "Written by T3 Code",
  "T3 Code \\((?:Alpha|Beta|Dev|Nightly|background compaction)\\)",
  "T3 Code for GitHub",
  "Enjoying T3 Code",
  "helps T3 Code grow",
  "Install T3 Code on your phone",
  "Use T3 Code on your phone",
  "T3 Code app for iPhone",
  "T3 Code problem",
  "about T3 Code (?:and send it )?to the T3 team",
  "Get T3 Code",
  "Download and reinstall T3 Code",
  // The first-run page brings accounts and chats over from T3 Code.
  "your T3 Code setup",
  "favorites\\. T3 Code stays as it is",
  "still working in T3 Code",
  't3code:\\s*"T3 Code"',
  "Could not read T3 Code's",
  // Client names that providers know T3 Code by.
  'CODEX_CLIENT_NAME\\s*=\\s*"T3 Code"',
  'agent_name_hint:\\s*"T3 Code"',
  'title:\\s*"T3 Code",\\s*version',
].join("|");
const NAME = new RegExp(`(${STILL_T3_CODE})|T3 Code`, "g");

export const renameProduct = (text: string) =>
  text.replace(NAME, (_match, kept?: string) => kept ?? PRODUCT_NAME);

/** Prompts about T3 Code's own repository and phone app, and its device management policies. */
const UNCHANGED_FILES =
  /\/(?:policyTemplates|triage\/triagePrompt|toolkits\/(?:feedback|homeWidgets)\/\w+)\.ts$/;
const CATALOG = /^(.*\/i18n\/translations\/)[\w-]+\.json$/;

type Catalog = Record<string, unknown>;
type MessageKey = (message: unknown) => string;

/**
 * Renames T3 Code in this repository's bundled text, so the sources stay as upstream has them and
 * merge cleanly. Tests and unbundled servers run the sources and still say T3 Code.
 */
export function productNamePlugin(): Plugin {
  const pathOf = (id: string) => id.split("?")[0]!.replaceAll("\\", "/");
  return {
    name: "chief:product-name",
    // After JSX is compiled, which joins a name that wraps over two lines.
    enforce: "post",
    load: {
      order: "pre",
      handler(id) {
        const path = pathOf(id);
        const folder = CATALOG.exec(path)?.[1];
        if (folder === undefined) return null;
        const english = readCatalog(`${folder}en.json`);
        return {
          code: JSON.stringify(renameCatalog(readCatalog(path), english, messageKey)),
          moduleType: "json",
        };
      },
    },
    transform(code, id) {
      const path = pathOf(id);
      if (!code.includes("T3 Code") || path.includes("/node_modules/") || CATALOG.test(path))
        return null;
      if (UNCHANGED_FILES.test(path)) return null;
      // ponytail: no source map, so columns after a renamed string are off by a few characters.
      return { code: renameProduct(code), map: null };
    },
    transformIndexHtml: renameProduct,
  };
}

const readCatalog = (path: string) => JSON.parse(NodeFS.readFileSync(path, "utf8")) as Catalog;

/** A message's catalog key when it has no context, as the app computes it from the renamed text. */
const messageKey: MessageKey = (message) => {
  // The repository root has no GT dependency of its own.
  const require = NodeModule.createRequire(
    new URL("../../packages/shared/package.json", import.meta.url),
  );
  const { hashContent } = require("gt-i18n/internal") as {
    hashContent: (content: unknown, options: { $format: "MESSAGE_TREE" }) => string;
  };
  return hashContent(message, { $format: "MESSAGE_TREE" });
};

export function renameCatalog(catalog: Catalog, english: Catalog, keyOf: MessageKey): Catalog {
  const renamed: Catalog = {};
  for (const [key, value] of Object.entries(catalog)) {
    const source = JSON.stringify(english[key] ?? "");
    // Translations word it differently, so the English text decides whether the name stays.
    if (source.includes("T3 Code") && renameProduct(source) === source) {
      renamed[key] = value;
      continue;
    }
    const text: unknown = JSON.parse(JSON.stringify(value).replaceAll("T3 Code", PRODUCT_NAME));
    renamed[key] = text;
    if (source.includes("T3 Code") && keyOf(english[key]) === key)
      renamed[keyOf(JSON.parse(renameProduct(source)))] = text;
  }
  return renamed;
}
