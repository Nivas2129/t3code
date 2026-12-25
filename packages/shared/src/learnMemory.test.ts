import type { LearnIdea, LearnRecall } from "@t3tools/contracts/learn";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { assert, it } from "vite-plus/test";

import { dueRecalls, ideaOrder, remember, standing, strength } from "./learnMemory.ts";

const DAY = 86_400_000;
const start = Date.parse("2026-01-01T00:00:00Z");
const idea = (id: string, after: ReadonlyArray<string> = [], memory: LearnIdea["memory"] = null) =>
  ({ id, title: id, why: "", after, memory }) satisfies LearnIdea;

it("lets a memory last longer only when time has passed", () => {
  const first = remember(null, "good", start);
  const crammed = remember(first, "good", start + 60_000);
  const spaced = remember(first, "good", start + first.days * DAY);
  assert.closeTo(crammed.days, first.days, 0.1);
  assert.isAbove(spaced.days, first.days * 2);
});

it("dims until it is due, and starts over after a slip", () => {
  let memory = remember(null, "good", start);
  let now = start;
  for (let turn = 0; turn < 4; turn += 1) {
    now += memory.days * DAY;
    memory = remember(memory, "good", now);
  }
  assert.equal(standing({ memory }, now), "solid");
  assert.closeTo(strength(memory, now + memory.days * DAY), 0.9, 0.001);
  assert.equal(standing({ memory }, now + memory.days * DAY), "fading");
  const slipped = remember(memory, "again", now + memory.days * DAY);
  assert.isBelow(slipped.days, memory.days / 2);
  assert.equal(slipped.lapses, 1);
});

it("mixes subjects when it asks", () => {
  const old = remember(null, "good", start);
  const recall = (threadId: string, ideaId: string) =>
    ({
      id: `${threadId}-${ideaId}`,
      threadId: ThreadId.make(threadId),
      ideaId,
      question: "",
      answer: "",
    }) satisfies LearnRecall;
  const due = dueRecalls(
    [
      { threadId: "a", ideas: [idea("1", [], old), idea("2", [], old), idea("3")] },
      { threadId: "b", ideas: [idea("4", [], old)] },
    ],
    [recall("a", "1"), recall("a", "2"), recall("a", "3"), recall("b", "4")],
    start + 30 * DAY,
  );
  assert.deepEqual(
    due.map(({ id }) => id),
    ["a-1", "b-4", "a-2"],
  );
});

it("orders ideas after what they build on, even in a loop", () => {
  const order = ideaOrder([
    idea("c", ["b"]),
    idea("b", ["a"]),
    idea("a"),
    idea("x", ["y"]),
    idea("y", ["x"]),
  ]);
  const at = (id: string) => order.findIndex((placed) => placed.idea.id === id);
  assert.isBelow(at("a"), at("b"));
  assert.isBelow(at("b"), at("c"));
  assert.equal(order.length, 5);
});
