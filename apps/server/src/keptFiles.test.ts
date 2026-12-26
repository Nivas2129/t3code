import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { isRebuilt, keepIgnoredFiles } from "./keptFiles.ts";

it("tells what a build makes again from what only an agent can", () => {
  const rebuilt = [
    "node_modules",
    "web/node_modules/",
    ".next/",
    "lib/src/model.g.dart",
    "ios/Flutter/Generated.xcconfig",
    "android/app/src/main/java/io/flutter/plugins/GeneratedPluginRegistrant.java",
    ".husky/_/pre-commit",
  ];
  const own = [
    "investigations/",
    ".env",
    "docs/build-notes.md",
    "data/orders.csv",
    "lib/generated.md",
  ];
  expect(rebuilt.filter((entry) => !isRebuilt(entry))).toEqual([]);
  expect(own.filter(isRebuilt)).toEqual([]);
});

const setUp = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const base = yield* fs.makeTempDirectoryScoped({ prefix: "t3-kept-files-" });
  const worktreePath = `${base}/worktrees/shop/cart`;
  yield* fs.makeDirectory(`${worktreePath}/notes`, { recursive: true });
  yield* fs.makeDirectory(`${worktreePath}/node_modules`);
  yield* fs.writeFileString(`${worktreePath}/notes/round-1.md`, "found it");
  const stdout = ["node_modules/", "notes/", "notes/round-1.md", ""].join("\n");
  const keep = keepIgnoredFiles({
    git: {
      execute: () =>
        Effect.succeed({
          exitCode: 0,
          stdout,
          stderr: "",
          stdoutTruncated: false,
          stderrTruncated: false,
        }),
    } as never,
    worktreePath,
    baseDir: base,
  });
  return { fs, base, worktreePath, keep };
});

it.effect("moves an agent's files out, and back when the checkout stays", () =>
  Effect.gen(function* () {
    const { fs, base, worktreePath, keep } = yield* setUp;
    const kept = `${base}/kept-files/shop/cart`;
    const { reason, putBack } = yield* keep;
    expect(reason).toBeNull();
    expect(yield* fs.readFileString(`${kept}/notes/round-1.md`)).toBe("found it");
    expect(yield* fs.readDirectory(worktreePath)).toEqual(["node_modules"]);
    yield* putBack;
    expect(yield* fs.readFileString(`${worktreePath}/notes/round-1.md`)).toBe("found it");
    // What an earlier removal kept is not touched.
    yield* keep;
    expect(yield* fs.exists(`${kept}-2/notes/round-1.md`)).toBe(true);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("has the checkout stay when its files can't be moved", () =>
  Effect.gen(function* () {
    const { fs, base, worktreePath, keep } = yield* setUp;
    yield* fs.writeFileString(`${base}/kept-files`, "in the way");
    expect((yield* keep).reason).toBe("its ignored files could not be kept");
    expect(yield* fs.exists(`${worktreePath}/notes/round-1.md`)).toBe(true);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
