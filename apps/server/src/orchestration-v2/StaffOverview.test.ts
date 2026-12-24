import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import type { Project } from "@t3tools/contracts/project";
import type { Chief } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { readmeAbout, staffOverview } from "./StaffOverview.ts";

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

it("takes what a project is about from its README, past badges and markup", () => {
  expect(
    readmeAbout("# Shop\n\n[![ci](a.svg)](b)\n<img>\n\n**Shop** sells [hats](x).\nMore."),
  ).toBe("Shop: Shop sells hats.");
  expect(readmeAbout("# Only a title\n")).toBe("Only a title");
  expect(readmeAbout("\n<div>\n")).toBeUndefined();
});

it("lists every project and its lead, and work by urgency without subagents or old threads", () => {
  const overview = staffOverview({
    about: new Map([["p" as never, "Sells hats."]]),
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
    { projectId: "p", title: "Shop", folder: "/shop", about: "Sells hats.", leadThreadId: "lead" },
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

it("shows one of several chiefs its own part, and where the rest is", () => {
  const chief = (id: string, projectIds: ReadonlyArray<string>) =>
    ({ id, name: id, threadId: `${id}-chief`, projectIds }) as unknown as Chief;
  // "home" is not named by any chief, so the first one has it.
  const all = [chief("Personal", []), chief("Work", ["shop"])];
  const seenBy = (own: Chief) =>
    staffOverview({
      projects: [
        { id: "shop", title: "Shop", workspaceRoot: "/shop" },
        { id: "home", title: "Home", workspaceRoot: "/home" },
      ] as unknown as ReadonlyArray<Project>,
      threads: [
        thread("shop work", { projectId: "shop" }),
        thread("home work", { projectId: "home" }),
        thread("errand", { projectId: "scratch", launchedFrom: { threadId: "Work-chief" } }),
      ],
      sinceMs: 0,
      chiefs: { all, own },
      linkOf: ({ id }) => id,
    });
  const work = seenBy(all[1]!);
  expect(work.projects.map(({ title }) => title)).toEqual(["Shop"]);
  expect(work.threads.map(({ threadId }) => threadId)).toEqual(["shop work", "errand"]);
  expect(work.otherChiefs).toEqual([
    {
      name: "Personal",
      threadId: "Personal-chief",
      projects: [{ projectId: "home", title: "Home" }],
    },
  ]);
  expect(seenBy(all[0]!).threads.map(({ threadId }) => threadId)).toEqual(["home work"]);
});
