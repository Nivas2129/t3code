import { CommandId, MessageId, type ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  LearnAsk,
  type LearnAnswerInput,
  type LearnBoard,
  LearnError,
  type LearnGrade,
  type LearnIdea,
  type LearnLanguage,
  type LearnNote,
  type LearnNoteInput,
  LearnPage,
  type LearnRecallInput,
  type LearnResearchInput,
  LearnResult,
  type LearnRun,
  type LearnRunInput,
  LearnSource,
  type LearnStartInput,
  type LearnState,
  type LearnStep,
} from "@t3tools/contracts/learn";
import { LEARN_BOARD_MESSAGE } from "@t3tools/shared/learnMessages";
import { remember, standing } from "@t3tools/shared/learnMemory";
import { secretIn } from "@t3tools/shared/privateText";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as StaffThreads from "../orchestration-v2/StaffThreads.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { runCode } from "./runCode.ts";

/** A step as the teacher writes it, with what the learner must not see yet. */
export interface NewLearnStep {
  readonly ideaId: string | null;
  readonly title: string;
  readonly body: string;
  readonly page: LearnPage | null;
  readonly hints: ReadonlyArray<string>;
  readonly ask:
    | { readonly kind: "read" }
    | { readonly kind: "explain"; readonly lookFor: string }
    | {
        readonly kind: "choose";
        readonly options: ReadonlyArray<{
          readonly text: string;
          readonly right: boolean;
          readonly why: string;
        }>;
      }
    | {
        readonly kind: "code";
        readonly language: LearnLanguage;
        readonly starter: string;
        readonly tests: string;
        readonly solution: string;
        readonly optimize: boolean;
      };
}

export interface NewLearnPlan {
  readonly title: string;
  readonly goal: string;
  readonly ideas: ReadonlyArray<Omit<LearnIdea, "memory">>;
}

export interface LearnMark {
  /** What the teacher says to the explanation that waits for it. */
  readonly explained?:
    | { readonly verdict: "right" | "partly" | "wrong"; readonly say: string }
    | undefined;
  readonly known?:
    | {
        readonly ideaId: string;
        readonly grade: LearnGrade;
        readonly recall: ReadonlyArray<{ readonly question: string; readonly answer: string }>;
      }
    | undefined;
  readonly note?: { readonly text: string; readonly replaces: string | undefined } | undefined;
}

export type NewLearnSource = Omit<LearnSource, "id">;

/** Subjects a learner studies: the map, the board with its steps, and what is due again. */
export class Learn extends Context.Service<
  Learn,
  {
    readonly subscribe: () => Stream.Stream<LearnState, LearnError>;
    readonly subscribeBoard: (threadId: ThreadId) => Stream.Stream<LearnBoard, LearnError>;
    readonly start: (input: LearnStartInput) => Effect.Effect<ThreadId, LearnError>;
    readonly answer: (input: LearnAnswerInput) => Effect.Effect<void, LearnError>;
    readonly run: (input: LearnRunInput) => Effect.Effect<LearnRun, LearnError>;
    readonly recall: (input: LearnRecallInput) => Effect.Effect<void, LearnError>;
    readonly note: (input: LearnNoteInput) => Effect.Effect<void, LearnError>;
    /** What the teacher needs to go on, for one that has forgotten or starts afresh. */
    readonly standing: (threadId: ThreadId) => Effect.Effect<string, LearnError>;
    readonly plan: (threadId: ThreadId, plan: NewLearnPlan) => Effect.Effect<string, LearnError>;
    /** Puts steps on the board behind those the learner has not done, or in their place. */
    readonly show: (
      threadId: ThreadId,
      steps: ReadonlyArray<NewLearnStep>,
      where: "behind" | "instead",
    ) => Effect.Effect<string, LearnError>;
    readonly mark: (threadId: ThreadId, mark: LearnMark) => Effect.Effect<string, LearnError>;
    /** Has sources found and read for a subject, or more of them. */
    readonly research: (input: LearnResearchInput) => Effect.Effect<void, LearnError>;
    /** Both are the reader's, named by its own thread. */
    readonly addSource: (
      readerId: ThreadId,
      source: NewLearnSource,
    ) => Effect.Effect<string, LearnError>;
    readonly sumUp: (readerId: ThreadId, digest: string) => Effect.Effect<string, LearnError>;
  }
>()("t3/learn/Learn") {}

const NOTES_KEPT = 40;
const RECALLS_PER_IDEA = 4;
const SOURCES_KEPT = 40;
/** Longer code than this is not worth its tokens; the file is in the step's folder. */
const TOLD_CODE_CHARS = 6_000;

/** Kept from the learner until they have answered. */
const Kept = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("read") }),
  Schema.Struct({ kind: Schema.Literal("explain"), lookFor: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal("choose"),
    right: Schema.Number,
    whys: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("code"),
    solution: Schema.String,
    optimize: Schema.Boolean,
  }),
]);
const Shown = Schema.Struct({
  title: Schema.String,
  body: Schema.String,
  page: Schema.NullOr(LearnPage),
  ask: LearnAsk,
  hints: Schema.Array(Schema.String),
});
const Payload = Schema.fromJsonString(Schema.Struct({ shown: Shown, kept: Kept }));
const decodePayload = Schema.decodeUnknownEffect(Payload);
const encodePayload = Schema.encodeEffect(Payload);
const ResultJson = Schema.fromJsonString(LearnResult);
const decodeResult = Schema.decodeUnknownEffect(ResultJson);
const encodeResult = Schema.encodeEffect(ResultJson);
const SourceJson = Schema.fromJsonString(LearnSource);
const decodeSource = Schema.decodeUnknownEffect(SourceJson);
const encodeSource = Schema.encodeEffect(SourceJson);
const Ids = Schema.fromJsonString(Schema.Array(Schema.String));
const decodeIds = Schema.decodeUnknownEffect(Ids);
const encodeIds = Schema.encodeEffect(Ids);

interface StepRow {
  readonly id: string;
  readonly ideaId: string | null;
  readonly payload: string;
  readonly result: string | null;
  readonly runs: number;
  readonly how: string | null;
}

interface IdeaRow {
  readonly threadId: string;
  readonly id: string;
  readonly title: string;
  readonly why: string;
  readonly after: string;
  readonly days: number | null;
  readonly lastAt: string | null;
  readonly dueAt: string | null;
  readonly lapses: number;
}

const isLearnError = Schema.is(LearnError);
const isStaffError = Schema.is(StaffThreads.StaffThreadError);
const storageError = (cause: unknown) =>
  isLearnError(cause)
    ? cause
    : isStaffError(cause)
      ? new LearnError({ message: cause.reason })
      : new LearnError({ message: `Could not read or save the lesson: ${String(cause)}` });
const refuse = (message: string) => Effect.fail(new LearnError({ message }));

const ask = (
  step: NewLearnStep,
): Effect.Effect<{ readonly ask: LearnAsk; readonly kept: typeof Kept.Type }, LearnError> => {
  switch (step.ask.kind) {
    case "read":
      return Effect.succeed({ ask: step.ask, kept: step.ask });
    case "explain":
      return Effect.succeed({ ask: { kind: "explain" }, kept: step.ask });
    case "code": {
      const { language, starter, tests, solution, optimize } = step.ask;
      return Effect.succeed({
        ask: { kind: "code", language, starter, tests },
        kept: { kind: "code", solution, optimize },
      });
    }
    case "choose": {
      const { options } = step.ask;
      const right = options.filter((option) => option.right);
      if (right.length !== 1)
        return refuse(`"${step.title}": exactly one option has to be right, not ${right.length}.`);
      const longest = Math.max(...options.map(({ text, right: is }) => (is ? 0 : text.length)));
      if (right[0]!.text.length > 40 && right[0]!.text.length > longest * 1.5)
        return refuse(
          `"${step.title}": the right option is much longer than the others, which gives it away. Make them alike.`,
        );
      return Random.shuffle(options).pipe(
        Effect.map((mixed) => ({
          ask: { kind: "choose" as const, options: mixed.map(({ text }) => text) },
          kept: {
            kind: "choose" as const,
            right: mixed.findIndex((option) => option.right),
            whys: mixed.map(({ why }) => why),
          },
        })),
      );
    }
  }
};

const sourceText = (source: LearnSource) =>
  [
    `- [${source.title}](${source.url}), ${source.by}${source.year === null ? "" : `, ${source.year}`} (${source.kind}${source.ideaId === null ? "" : `, for ${source.ideaId}`}): ${source.gist}`,
    ...source.points.map((point) => `  - ${point}`),
    ...(source.part === "" ? [] : [`  - Worth reading in it: ${source.part}`]),
  ].join("\n");

const runWords = (run: LearnRun) =>
  [
    `outcome: ${run.outcome}`,
    ...run.checks.map(
      ({ name, ok, detail }) => `${ok ? "ok" : "not ok"} ${name}${detail ? ` | ${detail}` : ""}`,
    ),
    run.output,
  ]
    .filter(Boolean)
    .join("\n");

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const staff = yield* StaffThreads.StaffThreads;
  const projects = yield* ProjectService.ProjectService;
  const config = yield* ServerConfig.ServerConfig;
  const path = yield* Path.Path;
  const random = yield* SecureRandom.SecureRandom;
  const codeContext = yield* Effect.context<
    FileSystem.FileSystem | Path.Path | ProcessRunner.ProcessRunner
  >();
  const changes = yield* PubSub.sliding<void>(1);
  const boards = yield* PubSub.sliding<ThreadId>(64);
  /** A run builds and starts programs, so only a few at once. */
  const runs = yield* Semaphore.make(2);
  /** Two quick answers must not both count for one step. */
  const writing = yield* Semaphore.make(1);

  // Made here rather than in a numbered migration, which would collide with upstream's next ones.
  yield* sql`
    CREATE TABLE IF NOT EXISTS learn_subjects (
      thread_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      goal TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS learn_ideas (
      thread_id TEXT NOT NULL,
      id TEXT NOT NULL,
      position INTEGER NOT NULL,
      title TEXT NOT NULL,
      why TEXT NOT NULL,
      after_ids TEXT NOT NULL,
      days REAL,
      last_at TEXT,
      due_at TEXT,
      lapses INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (thread_id, id)
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS learn_steps (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      idea_id TEXT,
      payload TEXT NOT NULL,
      result TEXT,
      how TEXT,
      runs INTEGER NOT NULL DEFAULT 0,
      told INTEGER NOT NULL DEFAULT 0
    )
  `;
  yield* sql`CREATE INDEX IF NOT EXISTS learn_steps_thread ON learn_steps (thread_id)`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS learn_recalls (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      idea_id TEXT NOT NULL,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      asked INTEGER NOT NULL DEFAULT 0
    )
  `;
  yield* sql`CREATE TABLE IF NOT EXISTS learn_notes (id TEXT PRIMARY KEY, text TEXT NOT NULL)`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS learn_readings (
      thread_id TEXT PRIMARY KEY,
      reader_id TEXT NOT NULL,
      digest TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS learn_sources (
      thread_id TEXT NOT NULL,
      url TEXT NOT NULL,
      payload TEXT NOT NULL,
      told INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (thread_id, url)
    )
  `;
  // Until 0.1.44 a step without a question was called that.
  yield* sql`
    UPDATE learn_steps SET payload = REPLACE(payload, '"kind":"next"', '"kind":"read"')
    WHERE payload LIKE '%"kind":"next"%'
  `;

  const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));
  const changed = PubSub.publish(changes, undefined).pipe(Effect.asVoid);
  const boardChanged = (threadId: ThreadId) =>
    PubSub.publish(boards, threadId).pipe(Effect.andThen(changed));

  const readIdeas = (threadId: ThreadId | null) =>
    sql<IdeaRow>`
      SELECT thread_id AS "threadId", id, title, why, after_ids AS "after", days,
        last_at AS "lastAt", due_at AS "dueAt", lapses
      FROM learn_ideas WHERE ${threadId} IS NULL OR thread_id = ${threadId}
      ORDER BY thread_id, position
    `.pipe(
      Effect.flatMap(
        Effect.forEach((row) =>
          decodeIds(row.after).pipe(
            Effect.map((after) => ({
              threadId: row.threadId,
              idea: {
                id: row.id,
                title: row.title,
                why: row.why,
                after,
                memory:
                  row.days === null || row.lastAt === null || row.dueAt === null
                    ? null
                    : { days: row.days, lastAt: row.lastAt, dueAt: row.dueAt, lapses: row.lapses },
              } satisfies LearnIdea,
            })),
          ),
        ),
      ),
    );

  const readNotes = sql<LearnNote>`SELECT id, text FROM learn_notes ORDER BY rowid`;

  const readState = Effect.gen(function* () {
    const subjects = yield* sql<{
      readonly threadId: string;
      readonly title: string;
      readonly goal: string;
      readonly createdAt: string;
      readonly lastAt: string;
      readonly done: number;
      readonly open: number;
    }>`
      SELECT thread_id AS "threadId", title, goal, created_at AS "createdAt", last_at AS "lastAt",
        (SELECT COUNT(*) FROM learn_steps AS steps
          WHERE steps.thread_id = subjects.thread_id AND result IS NOT NULL) AS done,
        (SELECT COUNT(*) FROM learn_steps AS steps
          WHERE steps.thread_id = subjects.thread_id AND result IS NULL) AS open
      FROM learn_subjects AS subjects
      WHERE NOT EXISTS (
        SELECT 1 FROM orchestration_v2_projection_threads AS threads
        WHERE threads.thread_id = subjects.thread_id
          AND threads.deleted_at IS NOT NULL
      )
      ORDER BY last_at DESC
    `;
    const ideas = Map.groupBy(yield* readIdeas(null), ({ threadId }) => threadId);
    // The one asked the fewest times, so that an idea is known and not one wording of it.
    const recalls = yield* sql<{
      readonly id: string;
      readonly threadId: string;
      readonly ideaId: string;
      readonly question: string;
      readonly answer: string;
    }>`
      SELECT id, thread_id AS "threadId", idea_id AS "ideaId", question, answer FROM (
        SELECT *, ROW_NUMBER() OVER (
          PARTITION BY thread_id, idea_id ORDER BY asked, rowid
        ) AS turn FROM learn_recalls
      ) WHERE turn = 1
    `;
    return {
      subjects: subjects.map(({ open, threadId, ...subject }) => ({
        ...subject,
        threadId: ThreadId.make(threadId),
        waiting: open > 0,
        ideas: (ideas.get(threadId) ?? []).map(({ idea }) => idea),
      })),
      recalls: recalls.map((recall) => ({ ...recall, threadId: ThreadId.make(recall.threadId) })),
      notes: yield* readNotes,
    } satisfies LearnState;
  }).pipe(Effect.mapError(storageError));

  const readRows = (threadId: ThreadId) => sql<StepRow>`
    SELECT id, idea_id AS "ideaId", payload, result, how, runs
    FROM learn_steps WHERE thread_id = ${threadId} ORDER BY rowid
  `;

  const readSources = (threadId: ThreadId) =>
    sql<{ readonly payload: string }>`
      SELECT payload FROM learn_sources WHERE thread_id = ${threadId} ORDER BY rowid
    `.pipe(Effect.flatMap(Effect.forEach(({ payload }) => decodeSource(payload))));

  const readReading = Effect.fnUntraced(function* (threadId: ThreadId) {
    const [row] = yield* sql<{ readonly readerId: string; readonly digest: string }>`
      SELECT reader_id AS "readerId", digest FROM learn_readings AS readings
      WHERE thread_id = ${threadId} AND NOT EXISTS (
        SELECT 1 FROM orchestration_v2_projection_threads AS threads
        WHERE threads.thread_id = readings.reader_id AND threads.deleted_at IS NOT NULL
      )
    `;
    return {
      readerId: row === undefined ? null : ThreadId.make(row.readerId),
      digest: row?.digest ?? "",
      sources: yield* readSources(threadId),
    };
  });

  const readBoard = (threadId: ThreadId) =>
    readRows(threadId).pipe(
      Effect.map((rows) => {
        const at = rows.findIndex(({ result }) => result === null);
        return at === -1 ? rows : rows.slice(0, at + 1);
      }),
      Effect.flatMap(
        Effect.forEach(({ id, ideaId, payload, result }) =>
          Effect.all({
            shown: decodePayload(payload).pipe(Effect.map(({ shown }) => shown)),
            result: result === null ? Effect.succeed(null) : decodeResult(result),
          }).pipe(
            Effect.map(({ shown, result: read }): LearnStep => ({
              id,
              ideaId,
              ...shown,
              result: read,
            })),
          ),
        ),
      ),
      Effect.zipWith(readReading(threadId), (steps, reading): LearnBoard => ({
        threadId,
        reading,
        steps,
      })),
      Effect.mapError(storageError),
    );

  const subscribeTo = <Change, State>(
    topic: PubSub.PubSub<Change>,
    concerns: (change: Change) => boolean,
    read: Effect.Effect<State, LearnError>,
  ) =>
    Stream.unwrap(
      PubSub.subscribe(topic).pipe(
        Effect.map((subscription) =>
          Stream.concat(
            Stream.fromEffect(read),
            Stream.fromSubscription(subscription).pipe(
              Stream.filter(concerns),
              Stream.mapEffect(() => read),
            ),
          ),
        ),
      ),
    );

  const tell = Effect.fnUntraced(function* (threadId: ThreadId, text: string) {
    const id = yield* random.uuidV7();
    yield* threads.dispatch({
      type: "message.dispatch",
      commandId: CommandId.make(`server:learn:${id}`),
      threadId,
      messageId: MessageId.make(`message:learn:${id}`),
      text,
      attachments: [],
      dispatchMode: { type: "queue_after_active" },
      createdBy: "user",
      creationSource: "server",
    });
  });

  const openSteps = Effect.fnUntraced(function* (threadId: ThreadId) {
    const open = (yield* readRows(threadId)).filter(({ result }) => result === null);
    return yield* Effect.forEach(open, ({ payload }) =>
      decodePayload(payload).pipe(
        Effect.map(({ kept, shown }) => ({ title: shown.title, kind: kept.kind })),
      ),
    );
  });

  const openText = Effect.fnUntraced(function* (threadId: ThreadId) {
    const open = yield* openSteps(threadId);
    return open.length === 0
      ? "The board is empty."
      : `Not done yet on the board: ${open.map(({ title, kind }) => `"${title}" (${kind})`).join(", ")}.`;
  });

  /** What the learner did since the teacher last heard, once it is the teacher's turn. */
  const report = Effect.fnUntraced(function* (threadId: ThreadId) {
    const rows = yield* sql<StepRow>`
      SELECT id, idea_id AS "ideaId", payload, result, how, runs FROM learn_steps
      WHERE thread_id = ${threadId} AND result IS NOT NULL AND told = 0 ORDER BY rowid
    `;
    const lines = yield* Effect.forEach(rows, (row, index) =>
      Effect.gen(function* () {
        const { shown, kept } = yield* decodePayload(row.payload);
        const result = yield* decodeResult(row.result);
        const head = `${index + 1}. "${shown.title}"${row.ideaId === null ? "" : ` (${row.ideaId})`}`;
        if (kept.kind === "read") return `${head}: read.`;
        if (kept.kind === "explain")
          return result.verdict === "shown"
            ? `${head}: could not say. You were looking for: ${kept.lookFor}`
            : `${head}, in my own words${row.how}:\n${result.answer}\n(You were looking for: ${kept.lookFor})`;
        if (kept.kind === "choose")
          return `${head}: ${result.verdict === "shown" ? "had to be shown the answer" : `${result.verdict}, "${result.answer}"`}${row.how}.`;
        return `${head}: ${result.verdict === "shown" ? "gave up and read your solution" : "all checks pass"} after ${row.runs} runs${row.how}. My code:\n\`\`\`\n${result.answer.slice(0, TOLD_CODE_CHARS)}\n\`\`\``;
      }),
    );
    if (lines.length === 0) return;
    const [{ fresh } = { fresh: 0 }] = yield* sql<{ readonly fresh: number }>`
      SELECT COUNT(*) AS fresh FROM learn_sources WHERE thread_id = ${threadId} AND told = 0
    `;
    yield* tell(
      threadId,
      [
        LEARN_BOARD_MESSAGE,
        ...lines,
        `(${yield* openText(threadId)} If t3_learn_state shows more by now, that is what counts.)`,
        ...(fresh === 0
          ? []
          : [`(${fresh} new sources were read for this subject: see t3_learn_state.)`]),
      ].join("\n"),
    );
    yield* sql`UPDATE learn_sources SET told = 1 WHERE thread_id = ${threadId}`;
    yield* sql`UPDATE learn_steps SET told = 1 WHERE thread_id = ${threadId} AND result IS NOT NULL`;
  });

  /** The step the learner is at. */
  const currentStep = Effect.fnUntraced(function* (threadId: ThreadId, stepId: string) {
    const current = (yield* readRows(threadId)).find(({ result }) => result === null);
    if (current?.id !== stepId)
      return yield* refuse("The board has moved on since. Look at the step that is open now.");
    return { row: current, ...(yield* decodePayload(current.payload)) };
  });

  const finish = Effect.fnUntraced(function* (input: {
    readonly threadId: ThreadId;
    readonly stepId: string;
    readonly ideaId: string | null;
    readonly result: Omit<LearnResult, "at">;
    readonly how: string;
  }) {
    const { threadId, stepId, ideaId, result, how } = input;
    const at = yield* nowIso;
    yield* sql`
      UPDATE learn_steps SET result = ${yield* encodeResult({ ...result, at })}, how = ${how}
      WHERE id = ${stepId}
    `;
    yield* sql`UPDATE learn_subjects SET last_at = ${at} WHERE thread_id = ${threadId}`;
    // What was planned next assumed that this went well. The first questions only show where to start.
    const missed = ideaId !== null && (result.verdict === "wrong" || result.verdict === "shown");
    if (missed)
      yield* sql`DELETE FROM learn_steps WHERE thread_id = ${threadId} AND result IS NULL`;
    const left = yield* openSteps(threadId);
    yield* boardChanged(threadId);
    // While they read, the teacher has time to prepare what comes after it.
    if (result.verdict === "waiting" || left.every(({ kind }) => kind === "read"))
      yield* report(threadId);
  });

  const howWords = (sure: boolean | null, hintsUsed: number) =>
    [
      ...(sure === null ? [] : [sure ? ", I was sure" : ", a guess"]),
      ...(hintsUsed > 0 ? [`, ${hintsUsed} hints`] : []),
    ].join("");

  const answer: Learn["Service"]["answer"] = Effect.fn("Learn.answer")(function* (input) {
    const { threadId, stepId, sure, hintsUsed, gaveUp } = input;
    yield* writing.withPermits(1)(
      Effect.gen(function* () {
        const { row, shown, kept } = yield* currentStep(threadId, stepId);
        const done = (
          result: Omit<LearnResult, "at">,
          how = howWords(gaveUp ? null : sure, hintsUsed),
        ) => finish({ threadId, stepId, ideaId: row.ideaId, result, how });
        if (kept.kind === "read")
          return yield* done({ answer: "", verdict: "right", why: "", solution: null }, "");
        if (kept.kind === "code") {
          if (!gaveUp) return yield* refuse("Run the code: it counts once every check passes.");
          return yield* done({
            answer: input.answer,
            verdict: "shown",
            why: "",
            solution: kept.solution,
          });
        }
        if (kept.kind === "explain")
          return yield* done(
            gaveUp
              ? // What a good answer holds is the teacher's own note, and it is their turn now.
                { answer: "", verdict: "shown", why: "", solution: null }
              : { answer: input.answer, verdict: "waiting", why: "", solution: null },
          );
        const options = shown.ask.kind === "choose" ? shown.ask.options : [];
        const rightOption = options[kept.right] ?? "";
        if (gaveUp)
          return yield* done({
            answer: "",
            verdict: "shown",
            why: kept.whys[kept.right] ?? "",
            solution: rightOption,
          });
        const chosen = options.indexOf(input.answer);
        if (chosen === -1) return yield* refuse("Choose one of the options.");
        const right = chosen === kept.right;
        yield* done({
          answer: input.answer,
          verdict: right ? "right" : "wrong",
          why: kept.whys[chosen] ?? "",
          solution: right ? null : rightOption,
        });
      }),
    );
  }, Effect.mapError(storageError));

  const folderOf = (threadId: ThreadId, stepId: string) =>
    path.join(config.baseDir, "learn", threadId.replaceAll(/[^\w-]/g, "_"), stepId);

  const execute = (input: Parameters<typeof runCode>[0]) =>
    runs.withPermits(1)(runCode(input)).pipe(Effect.provideContext(codeContext));

  const run: Learn["Service"]["run"] = Effect.fn("Learn.run")(function* (input) {
    const { threadId, stepId, code, hintsUsed } = input;
    const { shown, kept } = yield* currentStep(threadId, stepId);
    if (shown.ask.kind !== "code" || kept.kind !== "code")
      return yield* refuse("There is no code to run in this step.");
    const ran = yield* execute({
      folder: folderOf(threadId, stepId),
      language: shown.ask.language,
      code,
      tests: shown.ask.tests,
      optimize: kept.optimize,
    });
    yield* writing.withPermits(1)(
      Effect.gen(function* () {
        yield* sql`UPDATE learn_steps SET runs = runs + 1 WHERE id = ${stepId} AND result IS NULL`;
        if (ran.outcome !== "passed") return;
        const { row } = yield* currentStep(threadId, stepId);
        yield* finish({
          threadId,
          stepId,
          ideaId: row.ideaId,
          result: { answer: code, verdict: "right", why: "", solution: kept.solution },
          how: howWords(null, hintsUsed),
        });
      }),
    );
    return ran;
  }, Effect.mapError(storageError));

  const gradeIdea = Effect.fnUntraced(function* (
    threadId: ThreadId,
    ideaId: string,
    grade: LearnGrade,
  ) {
    const found = (yield* readIdeas(threadId)).find(({ idea }) => idea.id === ideaId);
    if (found === undefined) return yield* refuse(`There is no idea "${ideaId}" on the map.`);
    const { days, lastAt, dueAt, lapses } = remember(
      found.idea.memory,
      grade,
      yield* Clock.currentTimeMillis,
    );
    yield* sql`
      UPDATE learn_ideas SET days = ${days}, last_at = ${lastAt}, due_at = ${dueAt},
        lapses = ${lapses}
      WHERE thread_id = ${threadId} AND id = ${ideaId}
    `;
  });

  const recall: Learn["Service"]["recall"] = Effect.fn("Learn.recall")(function* (input) {
    yield* writing.withPermits(1)(gradeIdea(input.threadId, input.ideaId, input.grade));
    yield* sql`UPDATE learn_recalls SET asked = asked + 1 WHERE id = ${input.recallId}`;
    yield* changed;
  }, Effect.mapError(storageError));

  const note: Learn["Service"]["note"] = Effect.fn("Learn.note")(function* ({ id, text }) {
    const secret = secretIn(text);
    if (secret !== null) return yield* refuse(`This holds ${secret}, which does not belong here.`);
    if (id !== undefined && text === "") yield* sql`DELETE FROM learn_notes WHERE id = ${id}`;
    else if (id !== undefined) yield* sql`UPDATE learn_notes SET text = ${text} WHERE id = ${id}`;
    else if (text !== "") {
      const [{ count } = { count: 0 }] = yield* sql<{
        readonly count: number;
      }>`SELECT COUNT(*) AS count FROM learn_notes`;
      if (count >= NOTES_KEPT)
        return yield* refuse("There is no room for more. Replace or remove an older line first.");
      const key = (yield* random.uuidV7()).slice(-5);
      yield* sql`INSERT INTO learn_notes (id, text) VALUES (${key}, ${text})`;
    }
    yield* changed;
  }, Effect.mapError(storageError));

  const notesText = readNotes.pipe(
    Effect.map((notes) =>
      notes.length === 0
        ? "About the learner: nothing noted yet."
        : `About the learner:\n${notes.map(({ id, text }) => `- [${id}] ${text}`).join("\n")}`,
    ),
  );

  const mapText = Effect.fnUntraced(function* (threadId: ThreadId) {
    const now = yield* Clock.currentTimeMillis;
    const ideas = yield* readIdeas(threadId);
    return ideas.length === 0
      ? "There is no map yet."
      : `Map (id: title, how it stands):\n${ideas.map(({ idea }) => `- ${idea.id}: ${idea.title}, ${standing(idea, now)}`).join("\n")}`;
  });

  const standingText: Learn["Service"]["standing"] = Effect.fn("Learn.standing")(function* (
    threadId,
  ) {
    const [subject] = yield* sql<{ readonly title: string; readonly goal: string }>`
      SELECT title, goal FROM learn_subjects WHERE thread_id = ${threadId}
    `;
    if (subject === undefined) return yield* refuse("This thread teaches nothing.");
    const past = (yield* readRows(threadId)).filter(({ result }) => result !== null).slice(-12);
    const lines = yield* Effect.forEach(past, (row) =>
      Effect.all([decodePayload(row.payload), decodeResult(row.result)]).pipe(
        Effect.map(
          ([{ shown }, result]) =>
            `- "${shown.title}" (${row.ideaId ?? "no idea"}, ${shown.ask.kind}): ${result.verdict}${row.how ?? ""}`,
        ),
      ),
    );
    const { digest, sources } = yield* readReading(threadId);
    return [
      `Subject: ${subject.title}. Goal: ${subject.goal || "not known yet"}`,
      yield* mapText(threadId),
      lines.length === 0 ? "No steps done yet." : `Last steps:\n${lines.join("\n")}`,
      yield* notesText,
      sources.length === 0
        ? "Sources: none read yet. The reader may still be at it."
        : `Sources read for this subject:\n${sources.map(sourceText).join("\n")}`,
      ...(digest === "" ? [] : [`What they say together:\n${digest}`]),
      yield* openText(threadId),
    ].join("\n\n");
  }, Effect.mapError(storageError));

  const plan: Learn["Service"]["plan"] = Effect.fn("Learn.plan")(function* (threadId, input) {
    const ids = new Set(input.ideas.map(({ id }) => id));
    if (ids.size !== input.ideas.length) return yield* refuse("Two ideas have the same id.");
    for (const { id, after } of input.ideas) {
      const unknown = after.find((other) => !ids.has(other) || other === id);
      if (unknown !== undefined)
        return yield* refuse(
          `"${id}" cannot build on "${unknown}", which is not another idea here.`,
        );
    }
    const known = (yield* readIdeas(threadId)).filter(
      ({ idea }) => idea.memory !== null && !ids.has(idea.id),
    );
    if (known.length > 0)
      return yield* refuse(
        `The learner already knows ${known.map(({ idea }) => idea.id).join(", ")}. Keep those on the map, under the same id.`,
      );
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`
          UPDATE learn_subjects SET title = ${input.title}, goal = ${input.goal}
          WHERE thread_id = ${threadId}
        `;
        yield* sql`DELETE FROM learn_ideas WHERE thread_id = ${threadId} AND days IS NULL`;
        for (const [position, idea] of input.ideas.entries())
          yield* sql`
            INSERT INTO learn_ideas (thread_id, id, position, title, why, after_ids)
            VALUES (${threadId}, ${idea.id}, ${position}, ${idea.title}, ${idea.why},
              ${yield* encodeIds(idea.after)})
            ON CONFLICT (thread_id, id) DO UPDATE SET position = excluded.position,
              title = excluded.title, why = excluded.why, after_ids = excluded.after_ids
          `;
      }),
    );
    yield* threads
      .dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make(`server:learn-title:${yield* random.uuidV7()}`),
        threadId,
        title: input.title,
      })
      .pipe(Effect.catch((cause) => Effect.logWarning("Could not name the subject", { cause })));
    yield* changed;
    return `${yield* mapText(threadId)}\n\n${yield* openText(threadId)}`;
  }, Effect.mapError(storageError));

  const show: Learn["Service"]["show"] = Effect.fn("Learn.show")(function* (
    threadId,
    steps,
    where,
  ) {
    const ideas = new Set((yield* readIdeas(threadId)).map(({ idea }) => idea.id));
    /** Planned before the teacher could know that something went wrong. */
    const outdated = Effect.gen(function* () {
      const last = (yield* readRows(threadId)).at(-1);
      if (where !== "behind" || last === undefined || last.result === null) return;
      const { verdict } = yield* decodeResult(last.result);
      if (last.ideaId !== null && (verdict === "wrong" || verdict === "shown"))
        return yield* refuse(
          "The learner got stuck in the meantime, and what stood behind that step is off the board. Nothing was put up. End your turn to hear about it; if you have, call again without `behind`.",
        );
    });
    yield* outdated;
    const ready = yield* Effect.forEach(
      steps,
      (step) =>
        Effect.gen(function* () {
          if (step.ideaId !== null && !ideas.has(step.ideaId))
            return yield* refuse(
              `"${step.title}" is about "${step.ideaId}", which is not on the map. Add it with t3_learn_plan first.`,
            );
          const id = yield* random.uuidV7();
          const parts = yield* ask(step);
          if (step.ask.kind === "code") {
            const trial = { ...step.ask, folder: folderOf(threadId, `${id}-trial`) };
            const solved = yield* execute({ ...trial, code: step.ask.solution });
            if (solved.outcome !== "passed")
              return yield* refuse(
                `"${step.title}": your own solution does not pass its checks, so nothing went on the board.\n${runWords(solved)}`,
              );
            const untouched = yield* execute({ ...trial, code: step.ask.starter });
            if (untouched.outcome === "passed")
              return yield* refuse(
                `"${step.title}": the starter passes every check as it is, so there is nothing to do in it. Nothing went on the board.`,
              );
          }
          const { title, body, page, hints } = step;
          return {
            id,
            ideaId: step.ideaId,
            payload: yield* encodePayload({
              shown: { title, body, page, hints, ask: parts.ask },
              kept: parts.kept,
            }),
          };
        }),
      { concurrency: 2 },
    );
    yield* writing.withPermits(1)(
      sql.withTransaction(
        Effect.gen(function* () {
          yield* outdated;
          if (where === "instead")
            yield* sql`DELETE FROM learn_steps WHERE thread_id = ${threadId} AND result IS NULL`;
          for (const { id, ideaId, payload } of ready)
            yield* sql`
              INSERT INTO learn_steps (id, thread_id, idea_id, payload)
              VALUES (${id}, ${threadId}, ${ideaId}, ${payload})
            `;
        }),
      ),
    );
    yield* boardChanged(threadId);
    const open = yield* openSteps(threadId);
    const task = open.findLastIndex(({ kind }) => kind !== "read");
    const next =
      task === -1
        ? "Now put one or two steps that use it `behind` it."
        : task === open.length - 1
          ? "So that they never wait, now put the `read` step of the next idea `behind` these. Then end your turn with one short line or none."
          : "That is enough for now: end your turn with one short line or none.";
    return `On the board. ${yield* openText(threadId)} ${next}`;
  }, Effect.mapError(storageError));

  const mark: Learn["Service"]["mark"] = Effect.fn("Learn.mark")(function* (threadId, input) {
    if (input.explained !== undefined) {
      const { verdict, say } = input.explained;
      const rows = yield* readRows(threadId);
      const waiting = yield* Effect.forEach(rows, (row) =>
        row.result === null
          ? Effect.succeed([])
          : decodeResult(row.result).pipe(
              Effect.map((result) => (result.verdict === "waiting" ? [{ row, result }] : [])),
            ),
      ).pipe(Effect.map((found) => found.flat().at(-1)));
      if (waiting === undefined)
        return yield* refuse("No explanation of the learner waits for you.");
      yield* sql`
        UPDATE learn_steps
        SET result = ${yield* encodeResult({ ...waiting.result, verdict, why: say })}
        WHERE id = ${waiting.row.id}
      `;
      yield* boardChanged(threadId);
    }
    if (input.known !== undefined) {
      const { ideaId, grade, recall: questions } = input.known;
      const did = yield* Effect.forEach(
        (yield* readRows(threadId)).filter(
          (row) =>
            row.result !== null &&
            // What they brought along shows in the first questions, which are about no idea yet.
            (row.ideaId === ideaId || (grade === "easy" && row.ideaId === null)),
        ),
        (row) => decodeResult(row.result),
      );
      if (grade !== "again" && !did.some(({ verdict }) => verdict === "right"))
        return yield* refuse(
          `The learner has not got a step about "${ideaId}" right yet, so you can't know that they know it. Have them use it first.`,
        );
      yield* writing.withPermits(1)(gradeIdea(threadId, ideaId, grade));
      for (const { question, answer: words } of questions)
        yield* sql`
          INSERT INTO learn_recalls (id, thread_id, idea_id, question, answer)
          VALUES (${yield* random.uuidV7()}, ${threadId}, ${ideaId}, ${question}, ${words})
        `;
      yield* sql`
        DELETE FROM learn_recalls WHERE thread_id = ${threadId} AND idea_id = ${ideaId}
          AND id NOT IN (
            SELECT id FROM learn_recalls WHERE thread_id = ${threadId} AND idea_id = ${ideaId}
            ORDER BY rowid DESC LIMIT ${RECALLS_PER_IDEA}
          )
      `;
      yield* changed;
    }
    if (input.note !== undefined)
      yield* note({
        text: input.note.text,
        ...(input.note.replaces ? { id: input.note.replaces } : {}),
      });
    return [yield* mapText(threadId), yield* notesText, yield* openText(threadId)].join("\n\n");
  }, Effect.mapError(storageError));

  /** The subject a reader reads for. */
  const readsFor = Effect.fnUntraced(function* (readerId: ThreadId) {
    const [row] = yield* sql<{ readonly threadId: string }>`
      SELECT thread_id AS "threadId" FROM learn_readings WHERE reader_id = ${readerId}
    `;
    if (row === undefined) return yield* refuse("This thread reads for no subject.");
    return ThreadId.make(row.threadId);
  });

  const addSource: Learn["Service"]["addSource"] = Effect.fn("Learn.addSource")(function* (
    readerId,
    source,
  ) {
    const threadId = yield* readsFor(readerId);
    const ideas = yield* readIdeas(threadId);
    if (source.ideaId !== null && !ideas.some(({ idea }) => idea.id === source.ideaId))
      return yield* refuse(
        `There is no idea "${source.ideaId}". Not saved.\n${yield* mapText(threadId)}`,
      );
    const saved = yield* readSources(threadId);
    if (saved.length >= SOURCES_KEPT && !saved.some(({ url }) => url === source.url))
      return yield* refuse(`${SOURCES_KEPT} sources are plenty. Not saved.`);
    const payload = yield* encodeSource({ ...source, id: yield* random.uuidV7() });
    yield* sql`
      INSERT INTO learn_sources (thread_id, url, payload)
      VALUES (${threadId}, ${source.url}, ${payload})
      ON CONFLICT (thread_id, url) DO UPDATE SET payload = excluded.payload
    `;
    yield* boardChanged(threadId);
    return `Saved. ${yield* mapText(threadId)}`;
  }, Effect.mapError(storageError));

  const sumUp: Learn["Service"]["sumUp"] = Effect.fn("Learn.sumUp")(function* (readerId, digest) {
    const threadId = yield* readsFor(readerId);
    yield* sql`UPDATE learn_readings SET digest = ${digest} WHERE thread_id = ${threadId}`;
    yield* boardChanged(threadId);
    return "Saved. End your turn with one short line.";
  }, Effect.mapError(storageError));

  const research: Learn["Service"]["research"] = Effect.fn("Learn.research")(
    function* (input) {
      const { threadId } = input;
      const [subject] = yield* sql<{ readonly title: string; readonly goal: string }>`
      SELECT title, goal FROM learn_subjects WHERE thread_id = ${threadId}
    `;
      if (subject === undefined) return yield* refuse("This subject is gone.");
      const { readerId, sources } = yield* readReading(threadId);
      if (readerId !== null && input.ask !== undefined) return yield* tell(readerId, input.ask);
      if (readerId !== null)
        return yield* tell(readerId, "Go on: find and read what is still missing.");
      const reader = yield* staff.openReader({
        title: `Reading: ${subject.title}`,
        teacherId: threadId,
      });
      yield* sql`
      INSERT INTO learn_readings (thread_id, reader_id, digest) VALUES (${threadId}, ${reader}, '')
      ON CONFLICT (thread_id) DO UPDATE SET reader_id = excluded.reader_id
    `;
      yield* boardChanged(threadId);
      yield* tell(
        reader,
        [
          `Find and read the best sources on: ${subject.title}${subject.goal === "" ? "" : `\nThe goal: ${subject.goal}`}`,
          ...(input.ask === undefined ? [] : [`In the learner's words: ${input.ask}`]),
          yield* mapText(threadId),
          yield* notesText,
          ...(sources.length === 0
            ? []
            : [`Saved already:\n${sources.map(({ url }) => `- ${url}`).join("\n")}`]),
        ].join("\n\n"),
      );
    },
    writing.withPermits(1),
    Effect.mapError(storageError),
  );

  const projectWords = Effect.fnUntraced(function* (projectId: ProjectId) {
    const project = yield* projects.getById(projectId);
    if (Option.isNone(project)) return yield* refuse("That project was not found.");
    return ` Teach it from their own project "${project.value.title}", in ${project.value.workspaceRoot}: read the code there first, and use its real files and lines. Change nothing in it.`;
  });

  const start: Learn["Service"]["start"] = Effect.fn("Learn.start")(function* (input) {
    const about = input.projectId === undefined ? "" : yield* projectWords(input.projectId);
    const now = yield* Clock.currentTimeMillis;
    const { subjects } = yield* readState;
    const known = subjects.flatMap(({ title, ideas }) => {
      const kept = ideas.filter((idea) => idea.memory !== null);
      return kept.length === 0
        ? []
        : [
            `- ${title}: ${kept.map((idea) => `${idea.title} (${standing(idea, now)})`).join(", ")}`,
          ];
    });
    const title = input.ask.split("\n")[0]!.slice(0, 80).trim();
    const threadId = yield* staff.openTeacher({
      title,
      chiefId: input.chiefId,
      modelSelection: input.modelSelection,
    });
    const at = yield* nowIso;
    yield* sql`
      INSERT INTO learn_subjects (thread_id, title, goal, created_at, last_at)
      VALUES (${threadId}, ${title}, '', ${at}, ${at})
    `;
    yield* changed;
    yield* tell(
      threadId,
      [
        input.ask,
        `(For you, from the app.${about} ${yield* notesText}${known.length === 0 ? "" : `\nLearned in other subjects:\n${known.join("\n")}`})`,
      ].join("\n\n"),
    );
    yield* research({ threadId, ask: input.ask }).pipe(
      Effect.catch((cause) => Effect.logWarning("Could not start reading for a lesson", { cause })),
    );
    return threadId;
  }, Effect.mapError(storageError));

  return Learn.of({
    subscribe: () => subscribeTo(changes, () => true, readState),
    subscribeBoard: (threadId) =>
      subscribeTo(boards, (changedId) => changedId === threadId, readBoard(threadId)),
    start,
    answer,
    run,
    recall,
    note,
    standing: standingText,
    plan,
    show,
    mark,
    research,
    addSource,
    sumUp,
  });
});

export const layer = Layer.effect(Learn, make);
