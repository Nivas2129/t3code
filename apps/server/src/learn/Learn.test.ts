import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { LearnAnswerInput } from "@t3tools/contracts/learn";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as StaffThreads from "../orchestration-v2/StaffThreads.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as Learn from "./Learn.ts";
import { readChecks } from "./runCode.ts";

const threadId = ThreadId.make("teacher");
const readerId = ThreadId.make("reader");

/** A learner's desk with a teacher who only listens. */
const withLesson = <A, E>(
  body: (desk: {
    readonly learn: Learn.Learn["Service"];
    readonly told: Array<string>;
    readonly board: Effect.Effect<
      ReadonlyArray<{
        readonly id: string;
        readonly title: string;
        readonly verdict: string | null;
      }>
    >;
    readonly answer: (
      stepId: string,
      input: Partial<LearnAnswerInput>,
    ) => ReturnType<Learn.Learn["Service"]["answer"]>;
  }) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const told: Array<string> = [];
    const context = yield* Layer.build(
      Learn.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            // What the teacher is told is the whole of what these do here.
            Layer.succeed(ThreadManagementService.ThreadManagementService, {
              dispatch: (command: { readonly type: string; readonly text?: string }) =>
                Effect.sync(() => {
                  if (command.type === "message.dispatch") told.push(command.text ?? "");
                }),
            } as unknown as ThreadManagementService.ThreadManagementService["Service"]),
            Layer.succeed(StaffThreads.StaffThreads, {
              ensure: () => Effect.die("A lesson has no chief."),
              openTeacher: () => Effect.succeed(threadId),
              openReader: () => Effect.succeed(readerId),
            }),
            Layer.succeed(ProjectService.ProjectService, {
              getById: () => Effect.succeedNone,
            } as unknown as ProjectService.ProjectService["Service"]),
            SqlitePersistence.layerMemory,
            ProcessRunner.layer,
            Layer.unwrap(
              FileSystem.FileSystem.pipe(
                Effect.flatMap((files) => files.makeTempDirectoryScoped()),
                Effect.map((folder) => ServerConfig.layerTest(folder, folder)),
              ),
            ),
          ),
        ),
      ),
    );
    const learn = Context.get(context, Learn.Learn);
    yield* learn.start({ ask: "Binary search\nin C" });
    yield* learn.plan(threadId, {
      title: "Binary search",
      goal: "Write one without a bug",
      ideas: [
        { id: "halving", title: "Halving", why: "", after: [] },
        { id: "bounds", title: "Bounds", why: "", after: ["halving"] },
      ],
    });
    const first = <T, F>(stream: Stream.Stream<T, F>) =>
      stream.pipe(Stream.runHead, Effect.map(Option.getOrThrow), Effect.orDie);
    return yield* body({
      learn,
      told,
      board: first(learn.subscribeBoard(threadId)).pipe(
        Effect.map(({ steps }) =>
          steps.map(({ id, title, result }) => ({ id, title, verdict: result?.verdict ?? null })),
        ),
      ),
      answer: (stepId, input) =>
        learn.answer({
          threadId,
          stepId,
          answer: "",
          sure: true,
          hintsUsed: 0,
          gaveUp: false,
          ...input,
        }),
    });
  }).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)));

const choose = (title: string) => ({
  ideaId: "halving",
  title,
  body: "How many looks for 1000 numbers?",
  page: null,
  hints: [],
  ask: {
    kind: "choose" as const,
    options: [
      { text: "10", right: true, why: "2^10 is 1024." },
      { text: "500", right: false, why: "That is half, once." },
    ],
  },
});

const python = (solution: string, starter = "def double(n):\n    pass\n") => ({
  ideaId: "bounds",
  title: "Double it",
  body: "Write it.",
  page: null,
  hints: [],
  ask: {
    kind: "code" as const,
    language: "python" as const,
    starter,
    tests:
      'from solution import double\nprint("ok two" if double(2) == 4 else f"not ok two | 2, {double(2)}, 4")\n',
    solution,
    optimize: false,
  },
});

it.effect("goes through the steps in turn and tells the teacher after the last", () =>
  withLesson(({ learn, told, board, answer }) =>
    Effect.gen(function* () {
      told.length = 0;
      yield* learn.show(threadId, [choose("One"), choose("Two")], "instead");
      const [one, ...hidden] = yield* board;
      assert.isEmpty(hidden);
      yield* answer(one!.id, { answer: "10" });
      assert.isEmpty(told);
      const [, two] = yield* board;
      assert.equal(two?.title, "Two");
      yield* answer(two!.id, { answer: "10", sure: false });
      assert.equal(told.length, 1);
      assert.include(told[0], '"One" (halving): right, "10", I was sure');
      assert.include(told[0], "a guess");
      const again = yield* Effect.flip(answer(two!.id, { answer: "10" }));
      assert.include(again.message, "moved on");
    }),
  ),
);

it.effect("drops what was planned next once something goes wrong", () =>
  withLesson(({ learn, told, board, answer }) =>
    Effect.gen(function* () {
      told.length = 0;
      yield* learn.show(threadId, [choose("One"), choose("Two")], "instead");
      yield* answer((yield* board)[0]!.id, { answer: "500" });
      assert.deepEqual(
        (yield* board).map(({ verdict }) => verdict),
        ["wrong"],
      );
      assert.equal(told.length, 1);
    }),
  ),
);

it.live("tries a code step out first, and counts it once the checks pass", () =>
  withLesson(({ learn, told, board }) =>
    Effect.gen(function* () {
      const bad = yield* Effect.flip(
        learn.show(threadId, [python("def double(n):\n    return n\n")], "instead"),
      );
      assert.include(bad.message, "not ok two | 2, 2, 4");
      const solution = "def double(n):\n    return n * 2\n";
      const done = yield* Effect.flip(
        learn.show(threadId, [python(solution, solution)], "instead"),
      );
      assert.include(done.message, "nothing to do");
      assert.isEmpty(yield* board);

      told.length = 0;
      yield* learn.show(threadId, [python(solution)], "instead");
      const stepId = (yield* board)[0]!.id;
      const run = (code: string) => learn.run({ threadId, stepId, code, hintsUsed: 1 });
      assert.deepEqual(
        [(yield* run("def double(n):\n    return 5")).outcome, (yield* run("def")).outcome],
        ["failed", "broken"],
      );
      assert.isNull((yield* board)[0]!.verdict);
      assert.equal((yield* run("def double(n):\n    return n + n")).outcome, "passed");
      assert.equal((yield* board)[0]!.verdict, "right");
      assert.include(told[0], "all checks pass after 3 runs, 1 hints");
    }),
  ),
);

it.effect("lights an idea only after the learner used it, and keeps it on the map", () =>
  withLesson(({ learn, board, answer }) =>
    Effect.gen(function* () {
      const known = {
        known: {
          ideaId: "halving",
          grade: "good" as const,
          recall: [{ question: "Why sorted?", answer: "Or half tells nothing." }],
        },
      };
      assert.include((yield* Effect.flip(learn.mark(threadId, known))).message, "not got a step");
      yield* learn.show(threadId, [choose("One")], "instead");
      yield* answer((yield* board)[0]!.id, { answer: "10" });
      yield* learn.mark(threadId, known);
      const state = yield* learn.subscribe().pipe(Stream.runHead, Effect.map(Option.getOrThrow));
      assert.equal(state.subjects[0]?.ideas[0]?.memory?.lapses, 0);
      assert.equal(state.recalls[0]?.question, "Why sorted?");
      const dropped = yield* Effect.flip(
        learn.plan(threadId, {
          title: "Other",
          goal: "",
          ideas: [
            { id: "a", title: "A", why: "", after: [] },
            { id: "b", title: "B", why: "", after: [] },
          ],
        }),
      );
      assert.include(dropped.message, "already knows halving");
    }),
  ),
);

it.effect("waits for the teacher's word on an explanation", () =>
  withLesson(({ learn, board, answer }) =>
    Effect.gen(function* () {
      yield* learn.show(
        threadId,
        [{ ...choose("Why"), ask: { kind: "explain", lookFor: "Order" } }],
        "instead",
      );
      yield* answer((yield* board)[0]!.id, { answer: "Because it is sorted" });
      assert.equal((yield* board)[0]!.verdict, "waiting");
      yield* learn.mark(threadId, {
        explained: { verdict: "partly", say: "And why does it help?" },
      });
      assert.equal((yield* board)[0]!.verdict, "partly");
    }),
  ),
);

it("reads checks and leaves the rest as what was printed", () => {
  assert.deepEqual(readChecks("hello\nok 1 - empty\nnot ok big | 9, 1, 2\n"), {
    checks: [
      { name: "empty", ok: true, detail: "" },
      { name: "big", ok: false, detail: "9, 1, 2" },
    ],
    printed: "hello",
  });
});

it.effect("shows what the reader saves, and tells the teacher with the next report", () =>
  withLesson(({ learn, told, board, answer }) =>
    Effect.gen(function* () {
      const source = {
        title: "In Search of an Understandable Consensus Algorithm",
        by: "Ongaro and Ousterhout",
        year: 2014,
        kind: "paper" as const,
        url: "https://raft.github.io/raft.pdf",
        gist: "The paper behind Raft.",
        points: ["One leader per term."],
        part: "Section 5",
        ideaId: "halving",
      };
      const lost = yield* Effect.flip(learn.addSource(readerId, { ...source, ideaId: "nowhere" }));
      assert.include(lost.message, "halving");
      yield* Effect.flip(learn.addSource(threadId, source));
      yield* learn.addSource(readerId, source);
      yield* learn.addSource(readerId, { ...source, gist: "Read again." });
      yield* learn.sumUp(readerId, "They agree.");
      const standing = yield* learn.standing(threadId);
      assert.include(standing, "Read again.");
      assert.include(standing, "They agree.");

      yield* learn.show(
        threadId,
        [{ ...choose("Theory"), ask: { kind: "read" as const } }, choose("Use it")],
        "instead",
      );
      told.length = 0;
      yield* answer((yield* board)[0]!.id, {});
      assert.isEmpty(told);
      yield* answer((yield* board)[1]!.id, { answer: "10" });
      assert.include(told[0], '"Theory" (halving): read.');
      assert.include(told[0], "1 new sources");
    }),
  ),
);
