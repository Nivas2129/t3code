import { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { followHandOvers } from "./followHandOvers.ts";

const id = (value: string) => ThreadId.make(value);
const at = (minute: number) => `2026-04-10T10:${String(minute).padStart(2, "0")}:00.000Z`;
const run = (thread: string, ordinal: number, from: number, to: number) => ({
  id: RunId.make(`${thread}-${ordinal}`),
  threadId: id(thread),
  startedAt: at(from),
  completedAt: at(to),
});
const message = (from: string, to: string, minute: number, runId: string | null = null) => ({
  fromId: id(from),
  threadId: id(to),
  runId: runId === null ? null : RunId.make(runId),
  at: at(minute),
});
const launch = (by: string, thread: string, minute: number) => ({
  byId: id(by),
  threadId: id(thread),
  at: at(minute),
});

it("keeps two requests to one lead apart", () => {
  const [first, second, ...more] = followHandOvers({
    chiefIds: new Set([id("chief")]),
    staffIds: new Set([id("chief"), id("lead")]),
    runs: [
      run("chief", 1, 0, 2),
      run("chief", 2, 5, 7),
      run("lead", 1, 2, 4),
      run("lead", 2, 7, 9),
      run("lead", 3, 20, 25),
      run("lead", 4, 40, 45),
    ],
    launches: [launch("lead", "a", 3), launch("lead", "b", 8)],
    messages: [
      message("chief", "lead", 1, "lead-1"),
      message("chief", "lead", 6, "lead-2"),
      // Worker a ends; in the same run the lead also writes to b, then reports.
      message("a", "lead", 20, "lead-3"),
      message("lead", "b", 21),
      message("lead", "chief", 22, "chief-3"),
      message("b", "lead", 40, "lead-4"),
      message("lead", "chief", 41, "chief-4"),
    ],
  });
  expect(more).toEqual([]);
  expect(first).toMatchObject({
    chiefRunId: "chief-1",
    runIds: ["lead-1", "lead-3"],
    workerIds: ["a"],
    reportedAt: at(22),
  });
  expect(second).toMatchObject({
    chiefRunId: "chief-2",
    runIds: ["lead-2", "lead-4"],
    workerIds: ["b"],
    reportedAt: at(41),
  });
});

it("follows a thread the chief launched itself", () => {
  const [own] = followHandOvers({
    chiefIds: new Set([id("chief")]),
    staffIds: new Set([id("chief")]),
    runs: [run("chief", 1, 0, 2)],
    launches: [launch("chief", "scratch", 1)],
    messages: [message("scratch", "chief", 9, "chief-2")],
  });
  expect(own).toMatchObject({ staffId: "scratch", workerIds: ["scratch"], reportedAt: at(9) });
});

it("does not take one chief's answer to another for a request", () => {
  const handOvers = followHandOvers({
    chiefIds: new Set([id("home"), id("work")]),
    staffIds: new Set([id("home"), id("work")]),
    runs: [
      run("home", 1, 0, 9),
      run("work", 1, 1, 9),
      run("home", 2, 12, 15),
      run("work", 2, 13, 20),
    ],
    launches: [],
    messages: [
      message("home", "work", 1, "work-1"),
      message("work", "home", 5, "home-1"),
      message("home", "work", 6, "work-1"),
      message("work", "home", 8, "home-2"),
      message("home", "work", 13, "work-2"),
      message("work", "home", 14, "home-2"),
    ],
  });
  expect(handOvers.map(({ chiefId, askedAt }) => [chiefId, askedAt])).toEqual([
    ["home", at(1)],
    ["home", at(6)],
    ["home", at(13)],
  ]);
});
