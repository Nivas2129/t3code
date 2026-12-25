import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { HandOver } from "@t3tools/contracts/handOver";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { resolveHandOver } from "./handOverState.ts";
import type { EnvironmentThreadShell } from "./models.ts";

const run = (runId: string, status: string, requestedAt = "2026-04-10T10:00:00.000Z") => ({
  latestRun: { runId, status, requestedAt },
  runtime: {
    status: status === "completed" ? "completed" : status,
    activeRunId: status === "running" ? runId : null,
  },
});
const thread = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    archivedAt: null,
    latestRun: null,
    runtime: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingBackgroundTasks: [],
    connectionPhase: "connected",
    source: {},
    ...over,
  }) as unknown as EnvironmentThreadShell;
const lead = (over = {}) => thread("lead", { source: { staffRole: "lead" }, ...over });
const handOver = (over: Record<string, unknown> = {}) =>
  ({
    chiefId: "chief",
    chiefRunId: "chief-1",
    staffId: "lead",
    runIds: ["lead-1"],
    workerIds: ["worker"],
    askedAt: "2026-04-10T10:00:00.000Z",
    reportedAt: null,
    ...over,
  }) as unknown as HandOver;
const resolve = (over: HandOver, ...threads: ReadonlyArray<EnvironmentThreadShell>) => {
  const state = resolveHandOver(
    over,
    [over, handOver({ chiefId: "other", chiefRunId: "other-1" })],
    new Map(threads.map((each) => [each.id as ThreadId, each])),
  );
  return state && [state.kind, state.thread.id, state.moving.length];
};

it("follows a request from the lead to its workers and back", () => {
  const idle = lead(run("lead-1", "completed"));
  expect(resolve(handOver({ workerIds: [] }), lead(run("lead-1", "running")))).toEqual([
    "working",
    "lead",
    1,
  ]);
  expect(resolve(handOver(), idle, thread("worker", run("w-1", "running")))).toEqual([
    "working",
    "worker",
    1,
  ]);
  expect(
    resolve(
      handOver(),
      idle,
      thread("worker", { ...run("w-1", "running"), hasPendingUserInput: true }),
    ),
  ).toEqual(["needs", "worker", 1]);
  expect(resolve(handOver(), idle, thread("worker", run("w-1", "interrupted")))).toEqual([
    "stopped",
    "worker",
    0,
  ]);
  const reported = handOver({ reportedAt: "2026-04-10T10:30:00.000Z" });
  expect(resolve(reported, idle, thread("worker", run("w-1", "completed")))).toEqual([
    "done",
    "worker",
    0,
  ]);
});

it("does not take a thread's other work for this request", () => {
  const reported = handOver({ reportedAt: "2026-04-10T10:30:00.000Z" });
  const later = thread("worker", run("w-2", "running", "2026-04-10T11:00:00.000Z"));
  expect(resolve(reported, lead(run("lead-7", "running")), later)).toEqual(["done", "worker", 0]);
  // The lead is on another request, and this one waits for its turn.
  expect(resolve(handOver({ workerIds: [] }), lead(run("lead-0", "running")))).toEqual([
    "queued",
    "lead",
    0,
  ]);
  // Nobody told the chief how it ended, so nothing is claimed.
  expect(
    resolve(
      handOver(),
      lead(run("lead-1", "completed")),
      thread("worker", run("w-1", "completed")),
    ),
  ).toBeNull();
});

it("looks through another chief to the lead that has it", () => {
  const passed = handOver({ staffId: "other", runIds: ["other-1"], workerIds: [] });
  const other = thread("other", { source: { staffRole: "chief" }, ...run("other-1", "completed") });
  expect(
    resolve(
      passed,
      other,
      lead(run("lead-1", "completed")),
      thread("worker", run("w-1", "running")),
    ),
  ).toEqual(["working", "worker", 1]);
});

it("leaves a lead's open question with the request it was about", () => {
  const asking = (createdAt: string) =>
    lead({
      ...run("lead-1", "completed"),
      hasPendingUserInput: true,
      source: {
        staffRole: "lead",
        pendingRuntimeRequest: { kind: "user_input", createdAt: DateTime.makeUnsafe(createdAt) },
      },
    });
  const stopped = thread("worker", run("w-1", "interrupted"));
  expect(resolve(handOver(), asking("2026-04-10T10:01:00.000Z"), stopped)?.[0]).toBe("needs");
  expect(resolve(handOver(), asking("2026-04-10T09:00:00.000Z"), stopped)).toEqual([
    "stopped",
    "worker",
    0,
  ]);
});

it("ends when chiefs pass work round in a circle", () => {
  const between = (chiefId: string, staffId: string, minute: number) =>
    handOver({
      chiefId,
      chiefRunId: `${chiefId}-1`,
      staffId,
      runIds: [`${staffId}-1`],
      workerIds: [],
      askedAt: `2026-04-10T10:${String(minute).padStart(2, "0")}:00.000Z`,
    });
  // Without the memory of what was seen, sixty of these never end.
  const handOvers = Array.from({ length: 60 }, (_, index) =>
    index % 2 === 0 ? between("home", "work", index) : between("work", "home", index),
  );
  const chief = (id: string) =>
    thread(id, { source: { staffRole: "chief" }, ...run(`${id}-1`, "running") });
  const threads = new Map(["home", "work"].map((id) => [id as ThreadId, chief(id)]));
  expect(resolveHandOver(handOvers[0]!, handOvers, threads)?.kind).toBe("working");
});
