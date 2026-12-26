import type { GitCommandError } from "@t3tools/contracts/git";
import { unquoteGitPatchPath } from "@t3tools/shared/gitPatchPath";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import type { GitVcsDriver } from "./vcs/GitVcsDriver.ts";

/** Folders that an install or a build makes again. */
const REBUILT_FOLDERS = new Set(
  `node_modules .venv venv __pycache__ .next .next-check .next-e2e .turbo .cache .pytest_cache
  .mypy_cache .ruff_cache .gradle .cxx .dart_tool .expo .angular .svelte-kit .parcel-cache Pods
  .symlinks ephemeral dist build target coverage DerivedData`.split(/\s+/),
);
const REBUILT_FILE =
  /(?:^|\/)(?:\.DS_Store|\.flutter-plugins.*|next-env\.d\.ts|local\.properties|Generated(?:PluginRegistrant)?\.\w+|flutter_export_environment\.sh)$|\.(?:tsbuildinfo|pyc|g\.dart|freezed\.dart|gr\.dart|config\.dart|mocks\.dart)$|(?:^|\/)\.husky\/_(?:\/|$)/;

/** Whether losing a file that Git ignores costs nothing but time. */
export const isRebuilt = (entry: string): boolean =>
  entry.split("/").some((part) => REBUILT_FOLDERS.has(part)) ||
  REBUILT_FILE.test(entry.replace(/\/$/, ""));

/** More than this is no folder of notes, and nobody would look through it. */
const ENTRY_LIMIT = 2_000;

const keptFilesRoot = (baseDir: string, path: Path.Path) => path.join(baseDir, "kept-files");

/**
 * Moves what Git ignores and nothing can make again out of a checkout that is about to be removed:
 * an agent's notes, scripts and data. Fails, or says why, when the checkout has to stay instead.
 */
export const keepIgnoredFiles = Effect.fn("keepIgnoredFiles")(function* (input: {
  readonly git: Pick<GitVcsDriver["Service"], "execute">;
  readonly worktreePath: string;
  readonly baseDir: string;
}): Effect.fn.Return<
  { readonly reason: string | null; readonly putBack: Effect.Effect<void> },
  GitCommandError,
  FileSystem.FileSystem | Path.Path
> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const nothing = { reason: null, putBack: Effect.void };
  const listed = yield* input.git.execute({
    operation: "StorageCleanup.keptFiles",
    cwd: input.worktreePath,
    args: ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory"],
    maxOutputBytes: 4 * 1024 * 1024,
    appendTruncationMarker: true,
  });
  if (listed.stdoutTruncated) return { ...nothing, reason: "has too many ignored files" };
  const entries = listed.stdout
    .split("\n")
    .map((line) => (line.startsWith('"') ? unquoteGitPatchPath(line) : line))
    .filter((entry) => entry !== "" && !isRebuilt(entry));
  if (entries.length === 0) return nothing;
  if (entries.length > ENTRY_LIMIT) return { ...nothing, reason: "has too many ignored files" };

  const root = path.join(
    keptFilesRoot(input.baseDir, path),
    path.basename(path.dirname(input.worktreePath)),
  );
  // The same folder may have been removed and made again before.
  let into = path.join(root, path.basename(input.worktreePath));
  for (let again = 2; yield* fs.exists(into).pipe(Effect.orElseSucceed(() => false)); again += 1)
    into = path.join(root, `${path.basename(input.worktreePath)}-${again}`);
  const moved: Array<readonly [from: string, to: string]> = [];
  const putBack = Effect.suspend(() =>
    Effect.forEach(moved.splice(0).toReversed(), ([from, to]) => fs.rename(to, from), {
      discard: true,
    }),
  ).pipe(
    Effect.catch((error) =>
      Effect.logWarning("could not put files back into a worktree", { into, error }),
    ),
  );
  const move = Effect.forEach(
    entries,
    Effect.fnUntraced(function* (entry) {
      const from = path.join(input.worktreePath, entry);
      // Git also lists what is inside a folder that has just moved as a whole.
      if (!(yield* fs.exists(from))) return;
      const to = path.join(into, entry);
      yield* fs.makeDirectory(path.dirname(to), { recursive: true });
      yield* fs.rename(from, to);
      moved.push([from, to]);
    }),
    { discard: true },
  );
  return yield* move.pipe(
    Effect.as({ reason: null, putBack }),
    Effect.catch((error) =>
      putBack.pipe(
        Effect.andThen(Effect.logWarning("could not keep a worktree's files", { into, error })),
        Effect.as({ reason: "its ignored files could not be kept", putBack: Effect.void }),
      ),
    ),
  );
});
