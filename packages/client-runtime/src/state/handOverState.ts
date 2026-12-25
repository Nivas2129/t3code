import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { HandOver } from "@t3tools/contracts/handOver";
import * as DateTime from "effect/DateTime";

import type { EnvironmentThreadShell } from "./models.ts";
import { isStaffThread } from "./staffInbox.ts";
import { toSortableTimestamp } from "./threadSort.ts";
import { resolveThreadListStatus } from "./threadStatus.ts";

export interface HandOverState {
  readonly kind: "needs" | "working" | "queued" | "done" | "stopped";
  /** Who can say most about it. */
  readonly thread: EnvironmentThreadShell;
  /** Since when, or for `done` when it was over. */
  readonly at: string;
  /** What a stop has to reach. */
  readonly moving: ReadonlyArray<EnvironmentThreadShell>;
}

const time = (iso: string | null | undefined) => toSortableTimestamp(iso ?? "") ?? 0;
const WORKING = new Set(["working", "preparing", "waiting"]);
const NEEDS_USER = new Set(["approval", "input", "action"]);

/** A lead can still have a question open from an earlier request, which is not about this one. */
function statusSince(thread: EnvironmentThreadShell, askedAt: string) {
  const question = thread.source.pendingRuntimeRequest;
  return resolveThreadListStatus(
    question != null && DateTime.toEpochMillis(question.createdAt) < time(askedAt)
      ? { ...thread, hasPendingApprovals: false, hasPendingUserInput: false }
      : thread,
  );
}

/**
 * How a request stands that a chief passed on. Null when nobody can say: its threads are gone, or
 * they stopped without a word to the chief.
 */
export function resolveHandOver(
  handOver: HandOver,
  handOvers: ReadonlyArray<HandOver>,
  threads: ReadonlyMap<ThreadId, EnvironmentThreadShell>,
  /** Chiefs can pass work round in a circle, so each request is looked at once. */
  seen: Set<HandOver> = new Set(),
): HandOverState | null {
  if (seen.has(handOver)) return null;
  seen.add(handOver);
  const staff = threads.get(handOver.staffId);
  if (staff === undefined) return null;
  const { askedAt, reportedAt } = handOver;
  const base = { at: askedAt, moving: [] };

  // Another chief has it: what became of it is with the leads that chief gave it to.
  if (staff.source.staffRole === "chief") {
    const further = handOvers
      .filter(
        ({ chiefId, chiefRunId }) =>
          chiefId === handOver.staffId && handOver.runIds.includes(chiefRunId),
      )
      .flatMap((next) => resolveHandOver(next, handOvers, threads, seen) ?? []);
    const first = (["needs", "working", "queued", "stopped", "done"] as const)
      .map((kind) => further.find((state) => state.kind === kind))
      .find((state) => state !== undefined);
    if (first !== undefined) return { ...first, moving: further.flatMap(({ moving }) => moving) };
  }

  // A thread goes on to other things once this is over.
  const forThis = (thread: EnvironmentThreadShell) =>
    thread === staff && isStaffThread(thread)
      ? thread.latestRun !== null && handOver.runIds.includes(thread.latestRun.runId)
      : reportedAt === null || time(thread.latestRun?.requestedAt) < time(reportedAt);
  const involved = [
    ...new Set([...handOver.workerIds.flatMap((id) => threads.get(id) ?? []), staff]),
  ].filter((thread) => thread.archivedAt === null && forThis(thread));
  const statusOf = new Map(involved.map((thread) => [thread, statusSince(thread, askedAt)]));
  const asking = involved.find((thread) => NEEDS_USER.has(statusOf.get(thread)!));
  const moving = involved.filter(
    (thread) => thread === asking || WORKING.has(statusOf.get(thread)!),
  );
  if (asking !== undefined) return { ...base, kind: "needs", thread: asking, moving };
  if (moving[0] !== undefined) return { ...base, kind: "working", thread: moving[0], moving };

  if (reportedAt !== null) {
    const worker = threads.get(handOver.workerIds.at(-1) ?? handOver.staffId) ?? staff;
    return { ...base, kind: "done", thread: worker, at: reportedAt };
  }
  const last = involved[0];
  if (last?.latestRun?.status === "interrupted" || last?.latestRun?.status === "cancelled")
    return { ...base, kind: "stopped", thread: last };
  // A lead does one thing at a time, and this has not had its turn.
  return handOver.workerIds.length === 0 && !forThis(staff) && staff.runtime?.activeRunId != null
    ? { ...base, kind: "queued", thread: staff }
    : null;
}
