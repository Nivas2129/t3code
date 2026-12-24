import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import type { Project } from "@t3tools/contracts/project";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { staffOverview } from "./StaffOverview.ts";

const at = (hour: number) =>
  DateTime.makeUnsafe(`2026-04-10T${String(hour).padStart(2, "0")}:00:00.000Z`);

const thread = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    projectId: "p",
    title: id,
    status: "completed",
    latestRunId: "run",
    activeRunId: null,
    pendingRuntimeRequest: null,
    lineage: { relationshipToParent: null },
    latestRunCompletedAt: at(9),
    latestVisibleMessage: { role: "assistant", text: `${id}  done` },
    updatedAt: at(9),
    ...over,
  }) as unknown as OrchestrationV2ThreadShell;

it("lists every project and its lead, and work by urgency without subagents or old threads", () => {
  const overview = staffOverview({
    projects: [
      { id: "p", title: "Shop", workspaceRoot: "/shop" },
      { id: "q", title: "Quiet", workspaceRoot: "/quiet" },
    ] as unknown as ReadonlyArray<Project>,
    threads: [
      thread("caller"),
      thread("older", { latestRunCompletedAt: at(7) }),
      thread("newer", { latestVisibleMessage: { role: "user", text: "x".repeat(900) } }),
      thread("yesterday", { latestRunCompletedAt: at(1) }),
      thread("sub", { lineage: { relationshipToParent: "subagent" } }),
      thread("lead", { staffRole: "lead", activeRunId: "r", latestRunCompletedAt: null }),
      thread("never ran", { latestRunId: null }),
      thread("asks", { pendingRuntimeRequest: {}, latestRunCompletedAt: at(1) }),
    ],
    sinceMs: DateTime.toEpochMillis(at(5)),
    callerId: "caller" as never,
    linkOf: ({ id }) => `link:${id}`,
  });
  expect(overview.projects).toEqual([
    { projectId: "p", title: "Shop", folder: "/shop", leadThreadId: "lead" },
    { projectId: "q", title: "Quiet", folder: "/quiet" },
  ]);
  expect(overview.threads.map(({ threadId, state }) => [threadId, state])).toEqual([
    ["asks", "needs_you"],
    ["lead", "working"],
    ["newer", "completed"],
    ["older", "completed"],
  ]);
  expect(overview.threads[2]?.last).toMatch(/^Asked: x{280}…$/);
  expect(overview.threads[3]?.last).toBe("older done");
});
