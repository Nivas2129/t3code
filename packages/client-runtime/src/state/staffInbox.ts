import { isLearnRole } from "@t3tools/contracts/orchestrationV2";
import type { EnvironmentThreadShell } from "./models.ts";
import { effectiveSnoozed } from "./threadSettled.ts";
import { toSortableTimestamp } from "./threadSort.ts";
import { hasUnseenCompletion, resolveThreadListRowStatus } from "./threadStatus.ts";

/** The chief, a project's lead or a teacher: rows of their own rather than threads in the list. */
export const isStaffThread = (thread: Pick<EnvironmentThreadShell, "source">): boolean =>
  thread.source.staffRole !== undefined;

export type StaffInboxReason = "question" | "approval" | "action" | "failed" | "done";

export interface StaffInboxEntry {
  readonly thread: EnvironmentThreadShell;
  readonly reason: StaffInboxReason;
  readonly at: string;
}

export interface StaffInbox {
  /** What only the user can move forward, longest waiting first. */
  readonly focus: ReadonlyArray<StaffInboxEntry>;
  /** `focus` and every result not opened yet, newest first. */
  readonly feed: ReadonlyArray<StaffInboxEntry>;
  /** Snoozed threads, next to wake first. */
  readonly later: ReadonlyArray<EnvironmentThreadShell>;
}

function inboxReason(thread: EnvironmentThreadShell): StaffInboxReason | null {
  switch (resolveThreadListRowStatus(thread)) {
    case "approval":
      return "approval";
    case "input":
      return "question";
    case "action":
    case "request":
      return "action";
    case "failed":
    case "limited":
      return "failed";
    case "ready":
      return hasUnseenCompletion(thread) ? "done" : null;
    default:
      return null;
  }
}

const time = (iso: string) => toSortableTimestamp(iso) ?? 0;

export function resolveStaffInbox(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  options: { readonly now: string },
): StaffInbox {
  const feed: Array<StaffInboxEntry> = [];
  const later: Array<EnvironmentThreadShell> = [];
  for (const thread of threads) {
    if (
      thread.archivedAt !== null ||
      thread.deletedAt !== null ||
      // The Learn page says what waits there.
      isLearnRole(thread.source.staffRole)
    )
      continue;
    if (effectiveSnoozed(thread, options)) {
      later.push(thread);
      continue;
    }
    const reason = inboxReason(thread);
    // Settling a thread says it is dealt with, unless it asks for something again.
    if (
      reason === null ||
      (thread.settledAt !== null && (reason === "done" || reason === "failed"))
    )
      continue;
    const at =
      (reason === "question" ? thread.pendingUserInputAt : null) ??
      thread.latestRun?.completedAt ??
      thread.updatedAt;
    feed.push({ thread, reason, at });
  }
  feed.sort((left, right) => time(right.at) - time(left.at));
  later.sort((left, right) => time(left.snoozedUntil ?? "") - time(right.snoozedUntil ?? ""));
  return { focus: feed.filter((entry) => entry.reason !== "done").reverse(), feed, later };
}

const spokenAt = (thread: EnvironmentThreadShell) =>
  thread.latestUserAuthoredMessageAt == null ? 0 : time(thread.latestUserAuthoredMessageAt);

/**
 * The staff thread that tells the user how `thread` went, or undefined when the user hears it from
 * the thread itself. A lead answers to the chief and a thread that staff launched to its launcher,
 * until the user talks to them directly: they wait where they spoke last. Nobody hears back about a
 * thread that some other agent launched, so that one speaks for itself.
 */
export function reportsTo(
  thread: EnvironmentThreadShell,
  threads: ReadonlyArray<EnvironmentThreadShell>,
): EnvironmentThreadShell | undefined {
  const role = thread.source.staffRole;
  if (role === "chief" || (role === undefined && thread.source.createdBy !== "agent"))
    return undefined;
  const above = threads.find(
    (candidate) =>
      candidate.archivedAt === null &&
      candidate.environmentId === thread.environmentId &&
      (role === "lead"
        ? candidate.source.staffRole === "chief"
        : candidate.source.staffRole !== undefined &&
          candidate.id === thread.source.launchedFrom?.threadId),
  );
  if (above === undefined) return undefined;
  const heardAbove = Math.max(
    spokenAt(above),
    ...(role === "lead" ? [] : [reportsTo(above, threads)].map((top) => (top ? spokenAt(top) : 0))),
  );
  return heardAbove > spokenAt(thread) ? above : undefined;
}

/** A lead still says a closing word to nobody after its report; that is no news either. */
const CLOSING_WORDS_MS = 30_000;

export interface LedResult {
  readonly thread: EnvironmentThreadShell;
  /** The chief's or lead's own answer came after it, and the user has read that. */
  readonly told: boolean;
}

/** Unread results that someone else reports to the user. */
export function resolveLedResults(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<LedResult> {
  const toldAt = (staff: EnvironmentThreadShell) =>
    staff.latestRun?.completedAt != null && !hasUnseenCompletion(staff)
      ? time(staff.latestRun.completedAt) + CLOSING_WORDS_MS
      : 0;
  const told = (above: EnvironmentThreadShell, at: number): boolean => {
    if (toldAt(above) >= at) return true;
    const next = reportsTo(above, threads);
    return next !== undefined && told(next, at);
  };
  return threads.flatMap((thread) => {
    const { latestRun } = thread;
    if (
      thread.archivedAt !== null ||
      latestRun?.completedAt == null ||
      latestRun.status !== "completed" ||
      !hasUnseenCompletion(thread)
    )
      return [];
    const above = reportsTo(thread, threads);
    return above === undefined ? [] : [{ thread, told: told(above, time(latestRun.completedAt)) }];
  });
}

/** Whether an agent's last words ask something, which its question tool should have carried. */
export const endsInQuestion = (reply: string) => /\?[\s"'”’*_`)\]]*$/.test(reply);
