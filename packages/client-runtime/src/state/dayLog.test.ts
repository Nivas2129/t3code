import type { RunLogEntry } from "@t3tools/contracts/project";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { resolveDayLog, withLiveRuns } from "./dayLog.ts";
import type { EnvironmentThreadShell } from "./models.ts";

const MIN = 60_000;
const iso = (minute: number) => DateTime.formatIso(DateTime.makeUnsafe(minute * MIN));
const run = (threadId: string, from: number, to: number | null, over: object = {}) =>
  ({
    runId: `${threadId}@${from}`,
    threadId,
    projectId: threadId[0],
    title: threadId,
    staffRole: null,
    status: "completed",
    startedAt: iso(from),
    completedAt: to === null ? null : iso(to),
    byUser: false,
    ...over,
  }) as unknown as RunLogEntry;

it("lays a day out by project and adds up work and waiting", () => {
  const day = resolveDayLog(
    [
      run("a1", 10, 20),
      run("b-lead", 5, 6, { staffRole: "lead" }),
      run("b1", 15, 35, { status: "failed" }),
      run("chief", 0, 1, { staffRole: "chief" }),
      // The user answered after 30 minutes; a lead's follow-up 5 minutes later is no wait.
      run("a1", 50, 60, { byUser: true }),
      run("a1", 65, null),
    ],
    70 * MIN,
  )!;
  expect(
    day.lanes.map(({ projectId, rows }) => [projectId, ...rows.map((row) => row.title)]),
  ).toEqual([
    ["", "chief"],
    ["b", "b-lead", "b1"],
    ["a", "a1"],
  ]);
  expect(day).toMatchObject({
    from: 0,
    to: 70 * MIN,
    jobs: 2,
    worked: 45 * MIN,
    busy: 40 * MIN,
    longestWait: { threadId: "a1", from: 20 * MIN, to: 50 * MIN },
  });
  expect(day.lanes[2]!.rows[0]!.waits).toHaveLength(1);
  expect(resolveDayLog([], 0)).toBeNull();
});

it("follows what runs now without reading the log again", () => {
  const shell = (id: string, from: number, to: number | null) =>
    ({
      id,
      projectId: "a",
      title: id,
      source: {},
      latestRun: {
        runId: `${id}@${from}`,
        status: to === null ? "running" : "completed",
        startedAt: iso(from),
        completedAt: to === null ? null : iso(to),
      },
    }) as unknown as EnvironmentThreadShell;
  const runs = withLiveRuns(
    [run("a1", 10, null)],
    [shell("a1", 10, 12), shell("a2", 13, null), shell("a3", 90, null)],
    { since: 0, until: 60 * MIN },
  );
  expect(runs.map(({ threadId, completedAt }) => [threadId, completedAt])).toEqual([
    ["a1", iso(12)],
    ["a2", null],
  ]);
});
