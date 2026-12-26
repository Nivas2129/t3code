import {
  type ChiefCard,
  type ChiefCardClearInput,
  ChiefCardError,
  type ChiefCardList,
  type MergeNote,
  type MergeStepDoneInput,
} from "@t3tools/contracts/chiefCard";
import type { HandOver } from "@t3tools/contracts/handOver";
import { MessageId, ProjectId, type RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ALLY_CHIEF_MESSAGE_PREFIX } from "@t3tools/contracts/ally";
import { cardAnswer, noteRefusal } from "@t3tools/shared/chiefNotebook";
import { pullRequestPage } from "@t3tools/shared/mergeList";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import { cardFromReply, questionFromReply } from "./cardFromReply.ts";
import { indexHandOvers, readHandOvers } from "./HandOvers.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

export type NewChiefCard = Pick<
  ChiefCard,
  "threadId" | "task" | "title" | "line" | "needs" | "projectId" | "replies" | "runId"
> &
  Partial<Pick<ChiefCard, "pullRequest">>;

/** What the chiefs put above the user's composer. */
export class ChiefCards extends Context.Service<
  ChiefCards,
  {
    readonly list: Effect.Effect<ChiefCardList, ChiefCardError>;
    readonly subscribe: () => Stream.Stream<ChiefCardList, ChiefCardError>;
    /** Takes the place of the task's card, if there is one. */
    readonly put: (card: NewChiefCard) => Effect.Effect<void, ChiefCardError>;
    /** The task has nothing left for the user. */
    readonly settle: (input: {
      readonly threadId: ThreadId;
      readonly runId: RunId;
      readonly task: string;
    }) => Effect.Effect<void, ChiefCardError>;
    /** The user has dealt with it. */
    readonly clear: (input: ChiefCardClearInput) => Effect.Effect<void, ChiefCardError>;
    /** A chief's run is over: its cards learn which words are theirs, and a forgotten one is made. */
    readonly finish: (input: {
      readonly threadId: ThreadId;
      readonly runId: RunId;
    }) => Effect.Effect<void, ChiefCardError>;
    /** What the staff says about pull requests, each in place of what it said before. */
    readonly noteMerges: (notes: ReadonlyArray<MergeNote>) => Effect.Effect<void, ChiefCardError>;
    /** The user has done what a merge left them to do. It stays done, whatever is said later. */
    readonly mergeStepDone: (input: MergeStepDoneInput) => Effect.Effect<void, ChiefCardError>;
    /** A chief or a lead took a step, so what was passed on may stand differently. */
    readonly moved: Effect.Effect<void>;
  }
>()("t3/orchestration-v2/ChiefCards") {}

const storageError = (cause: unknown) =>
  new ChiefCardError({ message: `Could not read or save the cards: ${String(cause)}` });
const Replies = Schema.fromJsonString(Schema.Array(Schema.String));
const decodeReplies = Schema.decodeUnknownSync(Replies);
const encodeReplies = Schema.encodeSync(Replies);

const MERGE_NOTE_DAYS = 30;

interface Row extends Omit<ChiefCard, "replies" | "projectId" | "messageId"> {
  readonly replies: string;
  readonly projectId: string | null;
  readonly messageId: string | null;
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const changes = yield* PubSub.sliding<void>(1);
  const steps = yield* PubSub.sliding<void>(1);
  /** As last read, so that a card never waits for them. Null until someone looks. */
  let handOvers: ReadonlyArray<HandOver> | null = null;
  /** Runs whose chief has said what the user should see. A finished run is reported twice. */
  const spoken = new Set<string>();
  const settings = yield* ServerSettings.ServerSettingsService;
  /** Whose lead brought a card the user has dealt with, for what they said about it. */
  const cleared = new Map<string, ProjectId | null>();
  const place = (threadId: ThreadId, title: string) => `${threadId}:${title}`;

  // Made here rather than in a numbered migration, which would collide with upstream's next ones.
  yield* sql`
    CREATE TABLE IF NOT EXISTS chief_cards (
      thread_id TEXT NOT NULL,
      task TEXT NOT NULL,
      title TEXT NOT NULL,
      line TEXT NOT NULL,
      needs TEXT,
      project_id TEXT,
      replies TEXT NOT NULL,
      run_id TEXT NOT NULL,
      message_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      pull_request TEXT,
      PRIMARY KEY (thread_id, task)
    )
  `;
  // The table came before this column.
  const columns = yield* sql<{ readonly name: string }>`PRAGMA table_info(chief_cards)`;
  if (!columns.some(({ name }) => name === "pull_request"))
    yield* sql`ALTER TABLE chief_cards ADD COLUMN pull_request TEXT`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS chief_merge_notes (
      page TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      gain TEXT NOT NULL,
      risk TEXT NOT NULL,
      after_urls TEXT NOT NULL,
      waits_for TEXT,
      updated_at TEXT NOT NULL,
      after_merge TEXT,
      after_merge_done INTEGER NOT NULL DEFAULT 0
    )
  `;
  const noteColumns = yield* sql<{ readonly name: string }>`PRAGMA table_info(chief_merge_notes)`;
  if (!noteColumns.some(({ name }) => name === "after_merge")) {
    yield* sql`ALTER TABLE chief_merge_notes ADD COLUMN after_merge TEXT`;
    yield* sql`ALTER TABLE chief_merge_notes ADD COLUMN after_merge_done INTEGER NOT NULL DEFAULT 0`;
  }
  yield* indexHandOvers.pipe(Effect.provideService(SqlClient.SqlClient, sql));

  const changed = PubSub.publish(changes, undefined).pipe(Effect.asVoid);
  const moved = PubSub.publish(steps, undefined).pipe(Effect.asVoid);
  const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));

  const readCards = sql<Row>`
    SELECT thread_id AS "threadId", task, title, line, needs, pull_request AS "pullRequest",
      project_id AS "projectId", replies, run_id AS "runId", message_id AS "messageId",
      created_at AS "createdAt", updated_at AS "updatedAt"
    FROM chief_cards ORDER BY created_at, task
  `.pipe(
    Effect.map((rows) =>
      rows.map((row): ChiefCard => ({
        ...row,
        replies: decodeReplies(row.replies),
        projectId: row.projectId === null ? null : ProjectId.make(row.projectId),
        messageId: row.messageId === null ? null : MessageId.make(row.messageId),
      })),
    ),
  );
  const readMergeNotes = sql<Omit<MergeNote, "after"> & { readonly after: string }>`
    SELECT url, gain, risk, after_urls AS "after", waits_for AS "waitsFor",
      CASE WHEN after_merge_done = 0 THEN after_merge END AS "afterMerge"
    FROM chief_merge_notes
  `.pipe(
    Effect.map((rows) =>
      rows.map((row): MergeNote => ({ ...row, after: decodeReplies(row.after) })),
    ),
  );
  const list = Effect.all({ cards: readCards, mergeNotes: readMergeNotes }).pipe(
    Effect.map((read): ChiefCardList => ({ ...read, handOvers: handOvers ?? [] })),
    Effect.mapError(storageError),
  );

  // Steps taken while it reads count as one.
  yield* Stream.fromSubscription(yield* PubSub.subscribe(steps)).pipe(
    Stream.runForEach(() =>
      readHandOvers.pipe(
        Effect.provideService(SqlClient.SqlClient, sql),
        Effect.flatMap((read) => {
          handOvers = read;
          return changed;
        }),
        Effect.catch((cause) =>
          Effect.logWarning("Could not follow what was passed on", { cause }),
        ),
      ),
    ),
    Effect.forkScoped,
  );

  const put: ChiefCards["Service"]["put"] = Effect.fn("ChiefCards.put")(function* (card) {
    const at = yield* now;
    yield* sql`
      INSERT INTO chief_cards (
        thread_id, task, title, line, needs, project_id, replies, run_id, pull_request,
        created_at, updated_at
      ) VALUES (
        ${card.threadId}, ${card.task}, ${card.title}, ${card.line}, ${card.needs},
        ${card.projectId}, ${encodeReplies(card.replies)}, ${card.runId},
        ${card.pullRequest ?? null}, ${at}, ${at}
      )
      ON CONFLICT (thread_id, task) DO UPDATE SET
        title = excluded.title, line = excluded.line, needs = excluded.needs,
        project_id = COALESCE(excluded.project_id, project_id), replies = excluded.replies,
        pull_request = COALESCE(excluded.pull_request, pull_request),
        run_id = excluded.run_id, message_id = NULL, updated_at = excluded.updated_at
    `;
    spoken.add(card.runId);
    yield* changed;
  }, Effect.mapError(storageError));

  const noteMerges: ChiefCards["Service"]["noteMerges"] = Effect.fn("ChiefCards.noteMerges")(
    function* (notes) {
      const at = yield* DateTime.now;
      const old = DateTime.formatIso(DateTime.subtract(at, { days: MERGE_NOTE_DAYS }));
      for (const { url, gain, risk, after, waitsFor, afterMerge } of notes)
        yield* sql`
          INSERT INTO chief_merge_notes (page, url, gain, risk, after_urls, waits_for, after_merge,
            updated_at)
          VALUES (${pullRequestPage(url)}, ${url}, ${gain}, ${risk}, ${encodeReplies(after)},
            ${waitsFor}, ${afterMerge ?? null}, ${DateTime.formatIso(at)})
          ON CONFLICT (page) DO UPDATE SET gain = excluded.gain, risk = excluded.risk,
            after_urls = excluded.after_urls, waits_for = excluded.waits_for,
            after_merge = excluded.after_merge, updated_at = excluded.updated_at
        `;
      yield* sql`DELETE FROM chief_merge_notes WHERE updated_at < ${old}`;
      yield* changed;
    },
    Effect.mapError(storageError),
  );

  const mergeStepDone: ChiefCards["Service"]["mergeStepDone"] = Effect.fn(
    "ChiefCards.mergeStepDone",
  )(function* ({ url }) {
    yield* sql`
      UPDATE chief_merge_notes SET after_merge_done = 1 WHERE page = ${pullRequestPage(url)}
    `;
    yield* changed;
  }, Effect.mapError(storageError));

  const settle: ChiefCards["Service"]["settle"] = Effect.fn("ChiefCards.settle")(function* (input) {
    spoken.add(input.runId);
    yield* sql`DELETE FROM chief_cards WHERE thread_id = ${input.threadId} AND task = ${input.task}`;
    yield* changed;
  }, Effect.mapError(storageError));

  const clear: ChiefCards["Service"]["clear"] = Effect.fn("ChiefCards.clear")(function* (input) {
    if (input.merged === true) {
      yield* sql`
        UPDATE chief_cards SET needs = NULL, replies = '[]', updated_at = ${yield* now}
        WHERE thread_id = ${input.threadId} AND task = ${input.task}
          AND updated_at = ${input.updatedAt}
      `;
      return yield* changed;
    }
    const gone = yield* sql<{ readonly title: string; readonly projectId: string | null }>`
      DELETE FROM chief_cards WHERE thread_id = ${input.threadId} AND task = ${input.task}
        AND updated_at = ${input.updatedAt}
      RETURNING title, project_id AS "projectId"
    `;
    for (const { title, projectId } of gone)
      cleared.set(
        place(input.threadId, title),
        projectId === null ? null : ProjectId.make(projectId),
      );
    yield* changed;
  }, Effect.mapError(storageError));

  const keepRefusals = Effect.fnUntraced(function* (
    threadId: ThreadId,
    runId: RunId,
    messages: ReadonlyArray<string>,
  ) {
    const answers = messages.flatMap((text) => {
      const answer = cardAnswer(text);
      // Only of a card that was there: anything else in that shape is an ordinary message.
      return answer !== null && cleared.has(place(threadId, answer.title)) ? [answer] : [];
    });
    if (answers.length === 0) return;
    const notes = (yield* settings.getSettings).chiefNotes[threadId] ?? [];
    const now = yield* Clock.currentTimeMillis;
    // The chief wrote it down itself.
    const noted = notes.some((note) => note.runId === runId);
    let next = notes;
    for (const { title, words } of answers) {
      const projectId = cleared.get(place(threadId, title)) ?? undefined;
      cleared.delete(place(threadId, title));
      if (!noted) next = noteRefusal(next, { title, words, now, runId, projectId });
    }
    if (next !== notes) yield* settings.updateSettings({ chiefNotes: { [threadId]: next } });
  });

  const finish: ChiefCards["Service"]["finish"] = Effect.fn("ChiefCards.finish")(function* ({
    threadId,
    runId,
  }) {
    const heard = yield* sql<{
      readonly id: string;
      readonly by: string;
      readonly text: string | null;
    }>`
      SELECT message_id AS "id", json_extract(payload_json, '$.createdBy') AS "by",
        json_extract(payload_json, '$.text') AS "text"
      FROM orchestration_v2_projection_messages
      WHERE run_id = ${runId} AND thread_id = ${threadId} AND role = 'user'
      ORDER BY created_at
    `;
    yield* keepRefusals(
      threadId,
      runId,
      heard.flatMap(({ by, text }) => (by === "user" && text !== null ? [text] : [])),
    );
    const [reply] = yield* sql<{ readonly id: string; readonly text: string }>`
      SELECT message_id AS "id", json_extract(payload_json, '$.text') AS "text"
      FROM orchestration_v2_projection_messages
      WHERE run_id = ${runId} AND thread_id = ${threadId} AND role = 'assistant'
        AND trim(json_extract(payload_json, '$.text')) <> ''
      ORDER BY created_at DESC LIMIT 1
    `;
    if (spoken.has(runId)) {
      if (reply === undefined) return;
      yield* sql`UPDATE chief_cards SET message_id = ${reply.id} WHERE run_id = ${runId}`;
      return yield* changed;
    }
    if (heard.some(({ by }) => by === "user")) {
      // They have written since a question was left in the chat, which is where one answers that.
      yield* sql`
        DELETE FROM chief_cards
        WHERE thread_id = ${threadId} AND needs = 'answer' AND task = substr(run_id, -60)
      `;
      yield* changed;
    }
    if (
      reply === undefined ||
      heard.length === 0 ||
      heard.some(({ id }) => id.startsWith(ALLY_CHIEF_MESSAGE_PREFIX))
    )
      return;
    const question = questionFromReply(reply.text);
    const [step] = yield* sql`
      SELECT 1 FROM orchestration_v2_projection_turn_items
      WHERE run_id = ${runId} AND type = 'dynamic_tool'
        AND (json_extract(payload_json, '$.toolName') LIKE '%t3_lead_assign'
          OR json_extract(payload_json, '$.toolName') LIKE '%t3_merge_list')
      LIMIT 1
    `;
    // Only what came in while the user may be elsewhere: they read the answer to their own words.
    const listed = yield* sql<{ readonly page: string }>`SELECT page FROM chief_merge_notes`;
    const said = heard.map(({ text }) => text?.toLowerCase() ?? "").join("\n");
    // Work that goes on, or that only has to be merged, is no result yet.
    const news =
      step === undefined &&
      !listed.some(({ page }) => said.includes(page)) &&
      heard.every(({ by }) => by === "agent")
        ? cardFromReply(reply.text)
        : null;
    const words = question ?? news;
    if (words === null) return;
    yield* put({
      ...words,
      threadId,
      runId,
      task: runId.slice(-60),
      needs: question === null ? null : "answer",
      projectId: null,
      replies: [],
    });
    yield* sql`UPDATE chief_cards SET message_id = ${reply.id} WHERE run_id = ${runId}`;
    yield* changed;
  }, Effect.mapError(storageError));

  return ChiefCards.of({
    list,
    subscribe: () =>
      Stream.unwrap(
        Effect.gen(function* () {
          const subscription = yield* PubSub.subscribe(changes);
          if (handOvers === null) yield* moved;
          return Stream.concat(
            Stream.fromEffect(list),
            Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => list)),
          );
        }),
      ),
    put,
    settle,
    clear,
    finish,
    noteMerges,
    mergeStepDone,
    moved,
  });
});

/** Alone, for tests: nothing tells it when a run is over. */
export const layerStore = Layer.effect(ChiefCards, make);

const layerFinisher = Layer.effectDiscard(
  Effect.gen(function* () {
    const cards = yield* ChiefCards;
    const threads = yield* ThreadManagementService.ThreadManagementService;
    yield* forkParked(
      Stream.runForEach(threads.streamReactorEvents("lifecycle"), (event) =>
        event.type === "run.updated"
          ? threads.getThreadShell(event.threadId).pipe(
              Effect.flatMap((thread) => {
                if (thread?.staffRole === undefined) return Effect.void;
                return thread.staffRole === "chief" && event.payload.status === "completed"
                  ? Effect.andThen(
                      cards.moved,
                      cards.finish({ threadId: event.threadId, runId: event.payload.id }),
                    )
                  : cards.moved;
              }),
              Effect.catch((cause) => Effect.logWarning("Could not finish a card", { cause })),
            )
          : Effect.void,
      ),
    );
  }),
);

export const layer = layerFinisher.pipe(Layer.provideMerge(layerStore));
