import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentThreadShell } from "./models.ts";
import { resolveStaffInbox } from "./staffInbox.ts";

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
