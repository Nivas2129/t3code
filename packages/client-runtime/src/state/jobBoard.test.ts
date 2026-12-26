import type { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { HandOver } from "@t3tools/contracts/handOver";
import { expect, it } from "vite-plus/test";

import type { CrewFloor } from "./crewFloor.ts";
import { resolveJobBoard } from "./jobBoard.ts";
import type { EnvironmentThreadShell } from "./models.ts";

const at = (hour: number) => `2026-04-10T${String(hour).padStart(2, "0")}:00:00.000Z`;
const thread = (id: string, status: string | null, over: Record<string, unknown> = {}) =>
  ({
    id,
    title: `${id} title`,
    archivedAt: null,
    latestRun: status === null ? null : { runId: `${id}-1`, status, requestedAt: at(9) },
    runtime:
      status === null ? null : { status, activeRunId: status === "running" ? `${id}-1` : null },
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingBackgroundTasks: [],
    connectionPhase: "connected",
    source: {},
    ...over,
  }) as unknown as EnvironmentThreadShell;
const lead = (id: string, status: string) => thread(id, status, { source: { staffRole: "lead" } });
const handOver = (over: Record<string, unknown>) =>
  ({
    chiefId: "chief",
    chiefRunId: "chief-1",
    runIds: [`${String(over.staffId)}-1`],
    workerIds: [],
    askedAt: at(9),
    reportedAt: null,
    result: null,
    ...over,
  }) as unknown as HandOver;
const board = (
  handOvers: ReadonlyArray<HandOver>,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  working: ReadonlyArray<EnvironmentThreadShell> = [],
) =>
  resolveJobBoard(handOvers, new Map(threads.map((each) => [each.id as ThreadId, each])), {
    stations: {
      needs: [],
      working: [{ lines: working.map((each) => ({ kind: "working", thread: each, at: at(8) })) }],
      done: [],
      asleep: [],
    },
  } as unknown as CrewFloor);

it("gives each worker a line, and a lead one only while nobody works for it", () => {
  const threads = [
    lead("web", "completed"),
    lead("api", "running"),
    thread("cart", "running"),
    thread("search", "running"),
    thread("mine", "running"),
  ];
  const { jobs } = board(
    [
      handOver({ staffId: "web", workerIds: ["cart", "search"], asked: "Fix the shop" }),
      handOver({ staffId: "api", askedAt: at(7), asked: "Speed up the api" }),
      // A follow-up to the same worker is not a second job.
      handOver({ staffId: "web", workerIds: ["cart"], askedAt: at(10), asked: "And the badge" }),
    ],
    threads,
    threads.slice(1),
  );
  expect(jobs.map(({ title, since }) => [title, since])).toEqual([
    ["Speed up the api", at(7)],
    ["mine title", at(8)],
    ["cart title", at(9)],
    ["search title", at(9)],
  ]);
});

it("tells an answer once, however many requests it is about", () => {
  const result = { title: "Both work", line: "Live since noon.", runId: "chief-9" as RunId };
  const done = { staffId: "web", reportedAt: at(12), result };
  const { jobs, results } = board(
    [
      handOver(done),
      handOver({ ...done, askedAt: at(10) }),
      handOver({ ...done, reportedAt: at(13), result: { ...result, runId: null, title: "Later" } }),
    ],
    [lead("web", "completed")],
  );
  expect(jobs).toEqual([]);
  expect(results.map(({ title }) => title)).toEqual(["Later", "Both work"]);
});
