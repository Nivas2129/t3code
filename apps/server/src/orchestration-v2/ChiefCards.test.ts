import { assert, it } from "@effect/vitest";
import { MessageId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ALLY_CHIEF_MESSAGE_PREFIX } from "@t3tools/contracts/ally";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import { cardFromReply, questionFromReply, titleFromRequest } from "./cardFromReply.ts";
import * as ChiefCards from "./ChiefCards.ts";

const layerTest = ChiefCards.layerStore.pipe(
  Layer.provideMerge(Layer.merge(SqlitePersistence.layerMemory, ServerSettings.layerTest())),
);

const threadId = ThreadId.make("chief");
const card = {
  threadId,
  task: "store-buttons",
  title: "Approve the store buttons",
  line: "The review found nothing.",
  needs: "action" as const,
  projectId: ProjectId.make("web"),
  replies: ["Merge it"],
  runId: RunId.make("run-1"),
};

const say = (runId: string, id: string, role: string, payload: Record<string, unknown>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      INSERT INTO orchestration_v2_projection_messages
        (message_id, thread_id, run_id, role, streaming, created_at, updated_at, payload_json)
      VALUES (${id}, ${threadId}, ${runId}, ${role}, 0, ${id}, ${id}, ${JSON.stringify(payload)})
    `;
  });

it.effect("keeps one card per task, and since when it waits", () =>
  Effect.gen(function* () {
    const cards = yield* ChiefCards.ChiefCards;
    yield* cards.put(card);
    const [first] = (yield* cards.list).cards;
    yield* say("run-1", "2", "assistant", { text: "Ready." });
    yield* cards.finish({ threadId, runId: card.runId });
    assert.equal((yield* cards.list).cards[0]?.messageId, MessageId.make("2"));

    yield* cards.put({ ...card, title: "Merged", needs: null, replies: [], projectId: null });
    const { cards: after } = yield* cards.list;
    assert.equal(after.length, 1);
    assert.deepInclude(after[0], {
      title: "Merged",
      needs: null,
      projectId: card.projectId,
      messageId: null,
      createdAt: first!.createdAt,
    });
  }).pipe(Effect.provide(layerTest)),
);

it.effect("does not clear a card the user has not seen", () =>
  Effect.gen(function* () {
    const cards = yield* ChiefCards.ChiefCards;
    yield* cards.put(card);
    yield* cards.clear({ threadId, task: card.task, updatedAt: "earlier" });
    const [open] = (yield* cards.list).cards;
    assert.isDefined(open);
    yield* cards.clear(open!);
    assert.isEmpty((yield* cards.list).cards);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("keeps a card whose pull request the user merged, as news", () =>
  Effect.gen(function* () {
    const cards = yield* ChiefCards.ChiefCards;
    const pullRequest = "https://github.com/a/b/pull/1";
    yield* cards.put({ ...card, pullRequest });
    const [open] = (yield* cards.list).cards;
    yield* cards.clear({ ...open!, merged: true });
    assert.deepInclude((yield* cards.list).cards[0], { needs: null, replies: [], pullRequest });
  }).pipe(Effect.provide(layerTest)),
);

it.effect("makes a card for a report the chief made none for, and for nothing else", () =>
  Effect.gen(function* () {
    const cards = yield* ChiefCards.ChiefCards;
    const run = (id: string) =>
      Effect.gen(function* () {
        yield* say(id, `${id}-9`, "assistant", { text: "The report is ready. It has 3 pages." });
        yield* cards.finish({ threadId, runId: RunId.make(id) });
      });
    yield* say("asked", "asked-1", "user", { text: "Hi", createdBy: "user" });
    yield* run("asked");
    yield* say("ally", `${ALLY_CHIEF_MESSAGE_PREFIX}a:1`, "user", {
      text: "Hi",
      createdBy: "agent",
    });
    yield* run("ally");
    yield* say("settled", "settled-1", "user", { text: "Done", createdBy: "agent" });
    yield* cards.settle({ threadId, runId: RunId.make("settled"), task: "report" });
    yield* run("settled");
    assert.isEmpty((yield* cards.list).cards);

    yield* cards.finish({ threadId, runId: RunId.make("settled") });
    assert.isEmpty((yield* cards.list).cards);

    yield* say("report", "report-1", "user", { text: "Done", createdBy: "agent" });
    yield* run("report");
    yield* cards.finish({ threadId, runId: RunId.make("report") });
    const { cards: open } = yield* cards.list;
    assert.equal(open.length, 1);
    assert.deepInclude(open[0], {
      title: "The report is ready",
      line: "It has 3 pages.",
      needs: null,
      messageId: MessageId.make("report-9"),
    });
  }).pipe(Effect.provide(layerTest)),
);

it.effect("makes no card for a report the chief only passed on", () =>
  Effect.gen(function* () {
    const cards = yield* ChiefCards.ChiefCards;
    const sql = yield* SqlClient.SqlClient;
    yield* say("step", "step-1", "user", { text: "Done", createdBy: "agent" });
    yield* say("step", "step-2", "assistant", { text: "The lead has the next part of it now." });
    yield* sql`
      INSERT INTO orchestration_v2_projection_turn_items
        (turn_item_id, thread_id, run_id, ordinal, type, status, updated_at, payload_json)
      VALUES ('item', ${threadId}, 'step', 1, 'dynamic_tool', 'completed', '1',
        ${JSON.stringify({ toolName: "mcp__t3-code__t3_lead_assign" })})
    `;
    yield* cards.finish({ threadId, runId: RunId.make("step") });

    // What is on the merge list needs no card besides.
    const url = "https://github.com/Acme/web/pull/7";
    yield* cards.noteMerges([
      { url, gain: "Opens faster", risk: "low", after: [], waitsFor: null },
    ]);
    yield* say("listed", "listed-1", "user", { text: `Done: ${url}`, createdBy: "agent" });
    yield* say("listed", "listed-2", "assistant", { text: "The pages open faster now, see PR 7." });
    yield* cards.finish({ threadId, runId: RunId.make("listed") });
    assert.isEmpty((yield* cards.list).cards);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("keeps a question the chief left in the chat until the user writes again", () =>
  Effect.gen(function* () {
    const cards = yield* ChiefCards.ChiefCards;
    const ask = (id: string, text: string) =>
      Effect.gen(function* () {
        yield* say(id, `${id}-1`, "user", { text: "Hi", createdBy: "user" });
        yield* say(id, `${id}-2`, "assistant", { text });
        yield* cards.finish({ threadId, runId: RunId.make(id) });
      });
    yield* cards.put(card);
    yield* ask("first", "Noted: green.\n\nNot applied yet. Shall the lead do it? Say so.");
    const { cards: open } = yield* cards.list;
    assert.deepInclude(
      open.find(({ task }) => task !== card.task),
      {
        title: "Shall the lead do it?",
        line: "Not applied yet.",
        needs: "answer",
      },
    );
    yield* ask("second", "The lead has it.");
    assert.deepEqual(
      (yield* cards.list).cards.map(({ task }) => task),
      [card.task],
    );
  }).pipe(Effect.provide(layerTest)),
);

it.effect("keeps a no from a card in the notebook, and nothing of a yes", () =>
  Effect.gen(function* () {
    const cards = yield* ChiefCards.ChiefCards;
    const settings = yield* ServerSettings.ServerSettingsService;
    const answer = (id: string, words: string, about = card.title) =>
      Effect.gen(function* () {
        yield* cards.put(card);
        yield* say(id, `${id}-1`, "user", {
          text: `About "${about}": ${words}`,
          createdBy: "user",
        });
        yield* cards.clear((yield* cards.list).cards[0]!);
        yield* cards.finish({ threadId, runId: RunId.make(id) });
        return (yield* settings.getSettings).chiefNotes[threadId] ?? [];
      });
    assert.isEmpty(yield* answer("yes", "Merge it"));
    // Not one of the cards, so it is only something the user wrote.
    assert.isEmpty(yield* answer("other", "No", "Something else"));
    const [note, ...more] = yield* answer("no", "No, keep the old ones");
    assert.isEmpty(more);
    assert.deepInclude(note, { projectId: card.projectId, runId: RunId.make("no") });
    assert.include(note?.text, `"${card.title}": "No, keep the old ones"`);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("keeps the newest word about a pull request", () =>
  Effect.gen(function* () {
    const cards = yield* ChiefCards.ChiefCards;
    const url = "https://github.com/acme/web/pull/7";
    const note = {
      url,
      gain: "Opens faster",
      risk: "high" as const,
      after: [],
      waitsFor: "A test",
    };
    yield* cards.noteMerges([note]);
    yield* cards.noteMerges([
      { ...note, url: `${url}/files`, risk: "low", after: [`${url}1`], waitsFor: null },
    ]);
    assert.deepEqual((yield* cards.list).mergeNotes, [
      { ...note, risk: "low", after: [`${url}1`], waitsFor: null, afterMerge: null },
    ]);
  }).pipe(Effect.provide(layerTest)),
);

it.effect("shows the cards before it knows what was passed on", () =>
  Effect.gen(function* () {
    const cards = yield* ChiefCards.ChiefCards;
    yield* cards.put(card);
    const [first, second] = yield* cards.subscribe().pipe(Stream.take(2), Stream.runCollect);
    assert.equal(first?.cards.length, 1);
    assert.deepEqual(second, first);
  }).pipe(Effect.provide(layerTest)),
);

it("finds a question only at the end", () => {
  assert.equal(questionFromReply("Which **branch**?")?.title, "Which branch?");
  assert.isNull(
    questionFromReply("Why did it fail? The key was old, so I had it replaced for good."),
  );
  assert.isNull(questionFromReply("See https://a.b/c?d=1 for the rest."));
});

it("reads a card out of a reply", () => {
  assert.deepEqual(
    cardFromReply("**Fixed:** the [login page](https://a.b/c) loads. 2 tests added."),
    {
      title: "Fixed: the login page loads",
      line: "2 tests added.",
    },
  );
  assert.deepEqual(cardFromReply("Done"), { title: "Done", line: "" });
  assert.isNull(cardFromReply("```\ncode\n```"));
  const long = cardFromReply(`${"word ".repeat(40)}end. More.`);
  assert.equal(long?.title.endsWith("word…"), true);
  assert.equal(long?.line.startsWith("word word"), true);
});

it.effect("keeps what a merge leaves to do until the user has done it", () =>
  Effect.gen(function* () {
    const cards = yield* ChiefCards.ChiefCards;
    const url = "https://github.com/a/b/pull/1";
    const note = { url, gain: "Faster", risk: "low" as const, after: [], waitsFor: null };
    const step = cards.list.pipe(Effect.map(({ mergeNotes }) => mergeNotes?.[0]?.afterMerge));
    yield* cards.noteMerges([{ ...note, afterMerge: "Restart the worker" }]);
    assert.equal(yield* step, "Restart the worker");
    yield* cards.mergeStepDone({ url: `${url}/files` });
    assert.isNull(yield* step);
    // The lead says it once more, with a later change.
    yield* cards.noteMerges([{ ...note, afterMerge: "Restart the worker" }]);
    assert.isNull(yield* step);
  }).pipe(Effect.provide(layerTest)),
);

it("names a request by what the user said", () => {
  assert.equal(
    titleFromRequest('The user says: "1878 is deployed now". So the earlier note is void.'),
    "1878 is deployed now",
  );
  assert.equal(titleFromRequest("Fix the cart. It is wrong."), "Fix the cart. It is wrong");
  assert.equal(titleFromRequest(""), "");
});
