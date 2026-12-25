import { isLearnRole } from "@t3tools/contracts/orchestrationV2";
import type { RunLogEntry } from "@t3tools/contracts/project";

import type { EnvironmentThreadShell } from "./models.ts";

/** Shorter breaks between a result and the next message are just the user reading. */
const WAIT_MS = 60_000;

export interface DayBar {
  readonly runId: string;
  readonly from: number;
  /** Null while it runs. */
  readonly to: number | null;
  readonly failed: boolean;
}
export interface DaySpan {
  readonly from: number;
  readonly to: number;
}
export interface DayRow {
  readonly threadId: string;
  readonly title: string;
  readonly staffRole: RunLogEntry["staffRole"];
  readonly bars: ReadonlyArray<DayBar>;
  /** From a result to the user's next message there. */
  readonly waits: ReadonlyArray<DaySpan>;
}
export interface DayLane {
  readonly projectId: string;
  readonly rows: ReadonlyArray<DayRow>;
}
export interface DayLog {
  readonly lanes: ReadonlyArray<DayLane>;
  readonly from: number;
  readonly to: number;
  readonly jobs: number;
  /** All agents' time added up, staff aside: they mostly pass things on. */
  readonly worked: number;
  /** Time in which at least one of them worked. */
  readonly busy: number;
  readonly longestWait: (DaySpan & { readonly threadId: string; readonly title: string }) | null;
}

/** Runs that began or moved on since the log was read. */
export function withLiveRuns(
  runs: ReadonlyArray<RunLogEntry>,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  window: { readonly since: number; readonly until: number },
): ReadonlyArray<RunLogEntry> {
  const byId = new Map(runs.map((run) => [run.runId, run]));
  for (const { latestRun: run, ...thread } of threads) {
    const role = thread.source.staffRole ?? null;
    // Lessons are no work.
    if (run?.startedAt == null || isLearnRole(role)) continue;
    const at = Date.parse(run.startedAt);
    if (at < window.since || at >= window.until) continue;
    byId.set(run.runId, {
      ...(byId.get(run.runId) ?? {
        runId: run.runId,
        projectId: thread.projectId,
        staffRole: role,
        startedAt: run.startedAt,
        byUser: thread.latestUserAuthoredMessageAt === thread.latestUserMessageAt,
      }),
      threadId: thread.id,
      title: thread.title,
      status: run.status,
      completedAt: run.completedAt,
    });
  }
  return [...byId.values()];
}

/** A day's runs as lanes: one per project, with a row per thread, in the order they first ran. */
export function resolveDayLog(runs: ReadonlyArray<RunLogEntry>, now: number): DayLog | null {
  if (runs.length === 0) return null;
  const sorted = runs
    .map((run) => ({
      run,
      from: Date.parse(run.startedAt),
      to: run.completedAt === null ? null : Date.parse(run.completedAt),
    }))
    .sort((left, right) => left.from - right.from);
  const lanes = new Map<
    string,
    Map<string, { title: string; staffRole: DayRow["staffRole"]; bars: DayBar[]; waits: DaySpan[] }>
  >();
  let longestWait: DayLog["longestWait"] = null;
  let worked = 0;
  let busy = 0;
  let busyUntil = 0;
  let last = 0;
  const jobs = new Set<string>();
  for (const { run, from, to } of sorted) {
    // The chief stands above the projects, wherever its thread is kept.
    const laneId = run.staffRole === "chief" ? "" : run.projectId;
    const lane = lanes.get(laneId) ?? new Map();
    lanes.set(laneId, lane);
    const row = lane.get(run.threadId) ?? {
      title: "",
      staffRole: run.staffRole,
      bars: [],
      waits: [],
    };
    lane.set(run.threadId, row);
    row.title = run.title;
    const previous = row.bars.at(-1);
    if (
      // Staff wait for the next job, not for an answer.
      run.staffRole === null &&
      run.byUser &&
      previous?.to != null &&
      from - previous.to >= WAIT_MS
    ) {
      const wait = { from: previous.to, to: from };
      row.waits.push(wait);
      if (longestWait === null || wait.to - wait.from > longestWait.to - longestWait.from)
        longestWait = { ...wait, threadId: run.threadId, title: run.title };
    }
    row.bars.push({ runId: run.runId, from, to, failed: run.status === "failed" });
    const end = to ?? now;
    last = Math.max(last, end);
    if (run.staffRole === null) {
      jobs.add(run.threadId);
      worked += end - from;
      busy += Math.max(0, end - Math.max(from, busyUntil));
      busyUntil = Math.max(busyUntil, end);
    }
  }
  return {
    lanes: [...lanes]
      .sort(([left], [right]) => Number(right === "") - Number(left === ""))
      .map(([projectId, rows]) => ({
        projectId,
        rows: [...rows]
          .map(([threadId, row]) => ({ threadId, ...row }))
          .sort(
            (left, right) => Number(left.staffRole === null) - Number(right.staffRole === null),
          ),
      })),
    from: sorted[0]!.from,
    to: last,
    jobs: jobs.size,
    worked,
    busy,
    longestWait,
  };
}
