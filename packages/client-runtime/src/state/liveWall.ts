import { isLearnRole } from "@t3tools/contracts/orchestrationV2";
import type { CrewFloor } from "./crewFloor.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import { isStaffThread } from "./staffInbox.ts";
import { toSortableTimestamp } from "./threadSort.ts";

export interface LiveTile {
  readonly kind: "working" | "needs" | "done";
  readonly thread: EnvironmentThreadShell;
}

/**
 * Every thread at work, side by side. What finishes while the user watches stays until they put it
 * away, and nothing changes places on its own.
 */
export function resolveLiveWall(
  floor: CrewFloor,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  options: { readonly since: number; readonly putAway: ReadonlySet<string> },
): ReadonlyArray<LiveTile> {
  const tiles = new Map<string, LiveTile>();
  for (const { lines } of Object.values(floor.stations).flat())
    for (const { kind, thread } of lines)
      // One thread can need the user and still count as under way.
      if (kind !== "done" && tiles.get(thread.id)?.kind !== "needs")
        tiles.set(thread.id, { kind, thread });
  for (const thread of threads) {
    const at = thread.latestRun?.completedAt ?? null;
    if (
      !tiles.has(thread.id) &&
      thread.archivedAt === null &&
      thread.source.staffRole !== "chief" &&
      !isLearnRole(thread.source.staffRole) &&
      at !== null &&
      (toSortableTimestamp(at) ?? 0) >= options.since
    )
      tiles.set(thread.id, { kind: "done", thread });
  }
  const all = [...tiles.values()];
  return (
    all
      // A lead only waits for its workers, and they show the work itself.
      .filter(
        ({ kind, thread }) =>
          kind === "needs" ||
          !isStaffThread(thread) ||
          !all.some(
            (other) => !isStaffThread(other.thread) && other.thread.projectId === thread.projectId,
          ),
      )
      .filter(
        ({ kind, thread }) =>
          kind !== "done" || !options.putAway.has(thread.latestRun?.runId ?? thread.id),
      )
      .sort(
        (left, right) =>
          left.thread.createdAt.localeCompare(right.thread.createdAt) ||
          left.thread.id.localeCompare(right.thread.id),
      )
  );
}
