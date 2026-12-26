import type { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { HandOver } from "@t3tools/contracts/handOver";

import { type CrewFloor } from "./crewFloor.ts";
import { resolveHandOver } from "./handOverState.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import { isStaffThread } from "./staffInbox.ts";
import { toSortableTimestamp } from "./threadSort.ts";

/** Something under way: a thread at work, or a request that waits for its lead. */
export interface BoardJob {
  readonly key: string;
  readonly kind: "working" | "queued";
  readonly title: string;
  readonly thread: EnvironmentThreadShell;
  /** When the user's request for it was passed on, or when a thread of its own began. */
  readonly since: string;
}

/** What came of a request, as the chief told it. */
export interface BoardResult {
  readonly key: string;
  readonly title: string;
  readonly line: string;
  /** Tells it in full. */
  readonly runId: RunId | null;
  readonly at: string;
  readonly thread: EnvironmentThreadShell;
}

export interface JobBoard {
  /** The longest under way first, then what has not begun. */
  readonly jobs: ReadonlyArray<BoardJob>;
  /** The newest first. */
  readonly results: ReadonlyArray<BoardResult>;
}

const time = (iso: string) => toSortableTimestamp(iso) ?? 0;

/** Everything the user has going on, one line per job, and what came of the rest. */
export function resolveJobBoard(
  handOvers: ReadonlyArray<HandOver>,
  threads: ReadonlyMap<ThreadId, EnvironmentThreadShell>,
  floor: CrewFloor,
  /** Leaves out what other chiefs passed on. */
  chiefId?: ThreadId | undefined,
): JobBoard {
  const jobs = new Map<string, BoardJob>();
  const results = new Map<string, BoardResult>();
  /** Shown as somebody's job, or held up by a question that stands elsewhere. */
  const placed = new Set<ThreadId>();
  const add = (job: BoardJob) => {
    const known = jobs.get(job.key);
    if (known === undefined || time(job.since) < time(known.since)) jobs.set(job.key, job);
  };
  for (const handOver of handOvers) {
    if (chiefId !== undefined && handOver.chiefId !== chiefId) continue;
    const state = resolveHandOver(handOver, handOvers, threads);
    if (state === null) continue;
    const { thread, moving } = state;
    const asked = handOver.asked ?? "";
    const since = handOver.askedAt;
    for (const { id } of moving) placed.add(id);
    if (state.kind === "queued")
      add({
        key: `${thread.id}:${since}`,
        kind: "queued",
        title: asked || thread.title,
        thread,
        since,
      });
    else if (state.kind === "working") {
      const workers = moving.filter((each) => !isStaffThread(each));
      for (const each of workers.length > 0 ? workers : [thread])
        add({
          key: each.id,
          kind: "working",
          // A worker is named after its job, a lead is not.
          title: isStaffThread(each) ? asked || each.title : each.title,
          thread: each,
          since,
        });
    } else if (state.kind === "done" && handOver.result != null) {
      const { runId, ...result } = handOver.result;
      // One answer can tell what came of several requests.
      const key = runId ?? `${thread.id}:${state.at}`;
      results.set(key, { key, ...result, runId, thread, at: state.at });
    }
  }
  for (const { lines } of Object.values(floor.stations).flat())
    for (const { kind, thread, at } of lines)
      if (kind === "working" && !placed.has(thread.id) && !jobs.has(thread.id))
        add({ key: thread.id, kind, title: thread.title, thread, since: at });
  return {
    jobs: [...jobs.values()].sort(
      (left, right) =>
        Number(left.kind === "queued") - Number(right.kind === "queued") ||
        time(left.since) - time(right.since),
    ),
    results: [...results.values()].sort((left, right) => time(right.at) - time(left.at)),
  };
}
