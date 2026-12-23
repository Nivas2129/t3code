import type { EnvironmentThreadShell } from "./models.ts";
import { effectiveSnoozed } from "./threadSettled.ts";
import { toSortableTimestamp } from "./threadSort.ts";
import { hasUnseenCompletion, resolveThreadListRowStatus } from "./threadStatus.ts";

/** The chief, or a project's lead: rows of their own rather than threads in the list. */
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
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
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
