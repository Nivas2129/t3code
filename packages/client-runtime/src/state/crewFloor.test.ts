import { describe, expect, it } from "vite-plus/test";

import { resolveCrewFloor } from "./crewFloor.ts";
import type { EnvironmentProject, EnvironmentThreadShell } from "./models.ts";

const NOW = "2026-04-10T12:00:00.000Z";

const project = (id: string, over = {}) =>
  ({ environmentId: "env", id, title: id, ...over }) as unknown as EnvironmentProject;

const thread = (id: string, projectId: string, over: Record<string, unknown> = {}) =>
  ({
    environmentId: "env",
    id,
    projectId,
    title: id,
    archivedAt: null,
    deletedAt: null,
    settledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingUserInputAt: null,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    pendingBackgroundTasks: [],
    runtime: null,
    blockedOnThreadWait: false,
    connectionPhase: "connected",
    remoteWorking: false,
    latestRun: null,
    latestUserMessageAt: null,
    updatedAt: "2026-04-10T09:00:00.000Z",
    source: {},
    ...over,
  }) as unknown as EnvironmentThreadShell;

const asking = { hasPendingUserInput: true, pendingUserInputAt: "2026-04-10T11:00:00.000Z" };
const working = { remoteWorking: true };
const finished = {
  lastVisitedAt: "2026-04-10T08:00:00.000Z",
  latestRun: { status: "completed", completedAt: "2026-04-10T11:30:00.000Z" },
};

describe("resolveCrewFloor", () => {
  it("places each project once, at its most urgent state, with every line it has", () => {
    const floor = resolveCrewFloor(
      [
        project("a"),
        project("b"),
        project("c"),
        project("scratch", { isScratch: true }),
        project("scratch-2", { isScratch: true }),
      ],
      [
        thread("a-done", "a", finished),
        thread("a-work", "a", working),
        thread("a-ask", "a", asking),
        thread("b-worker", "b", working),
        thread("b-lead", "b", { ...working, source: { staffRole: "lead" } }),
        thread("c-old", "c", { ...asking, archivedAt: NOW }),
        thread("chief", "scratch", { ...working, source: { staffRole: "chief" } }),
        thread("chief-2", "scratch-2", { ...asking, source: { staffRole: "chief" } }),
        thread("errand", "scratch", asking),
      ],
      { now: NOW },
    );
    const placed = Object.fromEntries(
      Object.entries(floor.stations).map(([state, stations]) => [
        state,
        stations.map((station) => [
          station.project.id,
          ...station.lines.map((line) => line.thread.id),
        ]),
      ]),
    );
    expect(placed).toEqual({
      needs: [
        ["a", "a-ask", "a-work", "a-done"],
        ["scratch", "errand"],
      ],
      working: [["b", "b-worker", "b-lead"]],
      done: [],
      asleep: [["c"]],
    });
    expect(floor.counts).toEqual({ needs: 2, working: 3, done: 1 });
    expect(floor.stations.working[0]?.lead?.id).toBe("b-lead");
  });
});
