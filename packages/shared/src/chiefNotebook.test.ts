import { ProjectId, RunId } from "@t3tools/contracts/baseSchemas";
import type { ChiefNote } from "@t3tools/contracts/settings";
import { expect, it } from "vite-plus/test";

import { notebookText, projectNotes, writeNote } from "./chiefNotebook.ts";

const shop = ProjectId.make("shop");
const runId = RunId.make("run");
const write = (notes: ReadonlyArray<ChiefNote>, over: Partial<Parameters<typeof writeNote>[1]>) =>
  writeNote(notes, { now: 1_000_000_000_000, runId, ...over });
const kept = (result: ReturnType<typeof writeNote>) => {
  if ("refused" in result) throw new Error(result.refused);
  return result;
};

it("writes, replaces and takes out notes", () => {
  const one = kept(write([], { note: "Keep answers short" }));
  const two = kept(write(one, { note: "PRs go into staging", projectId: shop }));
  // Written in the same instant, still two notes to name.
  expect(two[0]!.id).not.toBe(two[1]!.id);
  // Said twice, noted once.
  expect(write(two, { note: "keep answers SHORT" })).toBe(two);
  const changed = kept(write(two, { note: "Answer in Hindi", replaces: two[0]!.id }));
  expect(changed.map(({ text }) => text)).toEqual(["Answer in Hindi", "PRs go into staging"]);
  expect(kept(write(changed, { replaces: two[1]!.id })).map(({ text }) => text)).toEqual([
    "Answer in Hindi",
  ]);
  expect(write(two, { replaces: "gone", note: "x" })).toHaveProperty("refused");
  expect(write(two, {})).toHaveProperty("refused");
});

it("gives a lead only its project's notes", () => {
  const notes = [
    { id: "a", text: "Keep answers short" },
    { id: "b", text: "PRs go into staging", projectId: shop },
  ];
  expect(projectNotes(notes, shop)).toContain("- PRs go into staging)");
  expect(projectNotes(notes, shop)).not.toContain("short");
  expect(projectNotes(notes, ProjectId.make("other"))).toBe("");
  expect(projectNotes(undefined, shop)).toBe("");
});

it("stays small enough for a provider to read whole", () => {
  let notes: ReadonlyArray<ChiefNote> = [];
  for (let index = 0; index < 200; index++) {
    const next = write(notes, { note: `${index} ${"\u0928".repeat(200)}` });
    if ("refused" in next) break;
    notes = next;
  }
  expect(notes.length).toBeGreaterThan(3);
  expect(new TextEncoder().encode(notebookText(notes)).length).toBeLessThan(4_000);
});
