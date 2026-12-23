import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentThreadShell } from "./models.ts";
import { endsInQuestion, reportsTo, resolveLedResults, resolveStaffInbox } from "./staffInbox.ts";

const NOW = "2026-04-10T12:00:00.000Z";

const thread = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id,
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
    runtime: null,
    blockedOnThreadWait: false,
    connectionPhase: "connected",
    remoteWorking: false,
    latestRun: null,
    updatedAt: "2026-04-10T09:00:00.000Z",
    source: {},
    ...over,
  }) as unknown as EnvironmentThreadShell;

const question = (id: string, at: string, over = {}) =>
  thread(id, { hasPendingUserInput: true, pendingUserInputAt: at, ...over });

const finished = (id: string, over = {}) =>
  thread(id, {
    lastVisitedAt: "2026-04-10T08:00:00.000Z",
    latestRun: { status: "completed", completedAt: "2026-04-10T11:30:00.000Z" },
    ...over,
  });

const ids = (rows: ReadonlyArray<{ readonly thread: EnvironmentThreadShell }>) =>
  rows.map((row) => row.thread.id);

describe("resolveStaffInbox", () => {
  it("puts only what waits on the user in Focus, longest waiting first", () => {
    const inbox = resolveStaffInbox(
      [
        thread("idle"),
        question("newer", "2026-04-10T11:00:00.000Z"),
        question("older", "2026-04-10T10:00:00.000Z"),
        finished("unread"),
        finished("settled", { settledAt: NOW }),
        question("archived", "2026-04-10T10:00:00.000Z", { archivedAt: NOW }),
        finished("snoozed", {
          snoozedAt: "2026-04-10T11:45:00.000Z",
          snoozedUntil: "2026-04-11T09:00:00.000Z",
        }),
      ],
      { now: NOW },
    );
    expect(ids(inbox.focus)).toEqual(["older", "newer"]);
    expect(ids(inbox.feed)).toEqual(["unread", "newer", "older"]);
    expect(inbox.later.map((row) => row.id)).toEqual(["snoozed"]);
  });
});

describe("staff-led results", () => {
  const at = (minute: string) => `2026-04-10T11:${minute}:00.000Z`;
  const done = (id: string, minute: string, visited: string, over = {}) =>
    finished(id, {
      projectId: "p",
      environmentId: "e",
      lastVisitedAt: at(visited),
      latestRun: { status: "completed", completedAt: at(minute) },
      ...over,
    });
  const chief = (visited: string) =>
    done("chief", "40", visited, {
      projectId: "home",
      source: { staffRole: "chief" },
      latestUserAuthoredMessageAt: at("10"),
    });
  const lead = (over = {}) => done("lead", "35", "00", { source: { staffRole: "lead" }, ...over });
  const worker = (over = {}) => done("worker", "30", "00", { source: launched, ...over });

  const launched = { createdBy: "agent", launchedFrom: { threadId: "lead" } };
  const told = (crew: ReadonlyArray<EnvironmentThreadShell>) =>
    resolveLedResults(crew).flatMap((result) => (result.told ? [result.thread.id] : []));

  it("counts a lead's and its worker's results as heard once the chief's answer is read", () => {
    const crew = [chief("41"), lead(), worker()];
    expect(told(crew)).toEqual(["lead", "worker"]);
    expect(told([chief("20"), lead(), worker()])).toEqual([]);
  });

  it("keeps a result the user asked for themselves, or that came after the answer", () => {
    const own = lead({ latestUserAuthoredMessageAt: at("20") });
    const mine = done("mine", "30", "00", { source: { createdBy: "user" } });
    const late = done("late", "50", "00", { source: launched });
    const stray = done("stray", "30", "00", {
      source: { createdBy: "agent", launchedFrom: { threadId: "mine" } },
    });
    const crew = [chief("41"), own, mine, late];
    expect(told(crew)).toEqual([]);
    expect(reportsTo(own, crew)).toBeUndefined();
    expect(reportsTo(late, crew)?.id).toBe("lead");
    // Its launcher is no lead, so nobody else would tell the user.
    expect(reportsTo(stray, [...crew, stray])).toBeUndefined();
  });

  it("hears a question in an agent's last words", () => {
    expect(endsInQuestion("Done. Open decision: commit and merge into `main`?")).toBe(true);
    expect(endsInQuestion("Which one? I took the first.")).toBe(false);
  });
});
