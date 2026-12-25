import type { LearnCheck, LearnLanguage, LearnRun } from "@t3tools/contracts/learn";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as ProcessRunner from "../processRunner.ts";

interface Toolchain {
  /** The learner's file and the file that checks it. */
  readonly files: readonly [solution: string, checks: string];
  readonly build?: (optimize: boolean) => ReadonlyArray<string>;
  readonly run: ReadonlyArray<string>;
}

const cFlags = (optimize: boolean) =>
  optimize
    ? ["-O3", "-march=native"]
    : ["-O1", "-g", "-fsanitize=address,undefined", "-fno-omit-frame-pointer"];

/** The checks import or include the solution under these names; the tool's description says so. */
const TOOLCHAINS = {
  python: { files: ["solution.py", "check.py"], run: ["python3", "check.py"] },
  javascript: { files: ["solution.mjs", "check.mjs"], run: ["node", "check.mjs"] },
  typescript: {
    files: ["solution.ts", "check.ts"],
    run: ["node", "--experimental-strip-types", "--no-warnings", "check.ts"],
  },
  c: {
    files: ["solution.c", "check.c"],
    build: (optimize) => ["cc", "-std=c17", ...cFlags(optimize), "check.c", "-o", "check", "-lm"],
    run: ["./check"],
  },
  cpp: {
    files: ["solution.cpp", "check.cpp"],
    build: (optimize) => ["c++", "-std=c++20", ...cFlags(optimize), "check.cpp", "-o", "check"],
    run: ["./check"],
  },
  go: {
    files: ["solution.go", "check.go"],
    build: () => ["go", "build", "-o", "check", "solution.go", "check.go"],
    run: ["./check"],
  },
  rust: {
    files: ["solution.rs", "check.rs"],
    build: () => ["rustc", "--edition", "2021", "-O", "check.rs", "-o", "check"],
    run: ["./check"],
  },
} satisfies Record<LearnLanguage, Toolchain>;

const MAX_OUTPUT_BYTES = 64_000;
const SHOWN_OUTPUT_CHARS = 6_000;
const CHECK = /^(not )?ok\b[\s:-]*(?:\d+ - )?(.*)$/;

/** `ok NAME` and `not ok NAME | what went wrong`, a line each; anything else is what the code printed. */
export function readChecks(stdout: string): {
  readonly checks: ReadonlyArray<LearnCheck>;
  readonly printed: string;
} {
  const checks: Array<LearnCheck> = [];
  const printed: Array<string> = [];
  for (const line of stdout.split("\n")) {
    const match = CHECK.exec(line);
    if (match === null) {
      printed.push(line);
      continue;
    }
    const [name = "", ...detail] = (match[2] ?? "").split(" | ");
    checks.push({
      name: name.trim(),
      ok: match[1] === undefined,
      detail: detail.join(" | ").trim(),
    });
  }
  return { checks, printed: printed.join("\n").trim() };
}

const shorten = (text: string) =>
  text.length <= SHOWN_OUTPUT_CHARS
    ? text
    : `${text.slice(0, SHOWN_OUTPUT_CHARS / 2)}\n…\n${text.slice(-SHOWN_OUTPUT_CHARS / 2)}`;

const broken = (output: string): LearnRun => ({ outcome: "broken", checks: [], output, ms: 0 });

/** Builds and runs a learner's code against its checks, in a folder that keeps the last try. */
export const runCode = Effect.fn("Learn.runCode")(function* (input: {
  readonly folder: string;
  readonly language: LearnLanguage;
  readonly code: string;
  readonly tests: string;
  /** Real speed instead of the checks that catch memory mistakes. */
  readonly optimize: boolean;
}) {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const processes = yield* ProcessRunner.ProcessRunner;
  const toolchain: Toolchain = TOOLCHAINS[input.language];
  const [solution, checks] = toolchain.files;
  yield* files.makeDirectory(input.folder, { recursive: true });
  yield* files.writeFileString(path.join(input.folder, solution), input.code);
  yield* files.writeFileString(path.join(input.folder, checks), input.tests);
  // The folder's own path only makes messages longer.
  const clean = (text: string) => text.replaceAll(`${input.folder}/`, "").trim();
  const run = ([command = "", ...args]: ReadonlyArray<string>, seconds: number) =>
    processes
      .run({
        command: command.startsWith("./") ? path.join(input.folder, command) : command,
        args,
        cwd: input.folder,
        timeout: `${seconds} seconds`,
        timeoutBehavior: "timedOutResult",
        maxOutputBytes: MAX_OUTPUT_BYTES,
        outputMode: "truncate",
      })
      .pipe(
        Effect.catchTags({
          ProcessSpawnError: () =>
            Effect.succeed({
              stdout: "",
              stderr: `${command} is not installed on this computer.`,
              code: 127,
              timedOut: false,
            }),
        }),
      );
  if (toolchain.build !== undefined) {
    const built = yield* run(toolchain.build(input.optimize), 60);
    if (built.code !== 0)
      return broken(shorten(clean(`${built.stdout}\n${built.stderr}`)) || "It did not build.");
  }
  const from = yield* Clock.currentTimeMillis;
  const ran = yield* run(toolchain.run, 10);
  const ms = (yield* Clock.currentTimeMillis) - from;
  if (ran.timedOut)
    return { outcome: "timeout", checks: [], output: "", ms } satisfies LearnRun as LearnRun;
  const { checks: read, printed } = readChecks(ran.stdout);
  const output = shorten(clean([printed, ran.stderr].filter(Boolean).join("\n")));
  if (read.length === 0 && ran.code === 0)
    return broken(
      `${output}\nThe checks printed no line \`ok NAME\` or \`not ok NAME | detail\`.`.trim(),
    );
  const failed = read.some(({ ok }) => !ok);
  const outcome = failed ? "failed" : ran.code !== 0 ? "broken" : "passed";
  return { outcome, checks: read, output, ms } satisfies LearnRun as LearnRun;
});
