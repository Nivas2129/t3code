import { isLearnRole } from "@t3tools/contracts/orchestrationV2";
import type { EnvironmentProject, EnvironmentThreadShell } from "./models.ts";
import { resolveStaffInbox, type StaffInboxReason } from "./staffInbox.ts";
import { toSortableTimestamp } from "./threadSort.ts";
import { resolveThreadListRowStatus } from "./threadStatus.ts";

export type CrewLine =
  | { readonly kind: "needs"; readonly thread: EnvironmentThreadShell; readonly at: string }
  | { readonly kind: "working"; readonly thread: EnvironmentThreadShell; readonly at: string }
  | { readonly kind: "done"; readonly thread: EnvironmentThreadShell; readonly at: string };

export type CrewState = CrewLine["kind"] | "asleep";

/** One project on the Overview, at its most urgent state. */
export interface CrewStation {
  readonly project: EnvironmentProject;
  readonly lead: EnvironmentThreadShell | undefined;
  readonly state: CrewState;
  /** What needs the user first, then what is under way, then unread results. */
  readonly lines: ReadonlyArray<CrewLine>;
  readonly lastActiveAt: string | null;
}

export interface CrewFloor {
  readonly stations: Readonly<Record<CrewState, ReadonlyArray<CrewStation>>>;
  /** Threads, not projects. */
  readonly counts: Readonly<Record<CrewLine["kind"], number>>;
}

const STATE_ORDER = { needs: 0, working: 1, done: 2, asleep: 3 } satisfies Record<
  CrewState,
  number
>;
const lineKind = (reason: StaffInboxReason) => (reason === "done" ? "done" : "needs");
const time = (iso: string | null) => (iso === null ? 0 : (toSortableTimestamp(iso) ?? 0));

export function resolveCrewFloor(
  projects: ReadonlyArray<EnvironmentProject>,
  threads: ReadonlyArray<EnvironmentThreadShell>,
  options: { readonly now: string },
): CrewFloor {
  const keyOf = (environmentId: string, projectId: string) => `${environmentId}\n${projectId}`;
  const lines = new Map<string, Array<CrewLine>>();
  const add = (line: CrewLine) => {
    const key = keyOf(line.thread.environmentId, line.thread.projectId);
    const list = lines.get(key);
    if (list) list.push(line);
    else lines.set(key, [line]);
  };
  for (const { thread, reason, at } of resolveStaffInbox(threads, options).feed)
    if (thread.source.staffRole !== "chief") add({ kind: lineKind(reason), thread, at });

  const leads = new Map<string, EnvironmentThreadShell>();
  const lastActive = new Map<string, string>();
  for (const thread of threads) {
    if (
      thread.archivedAt !== null ||
      thread.deletedAt !== null ||
      thread.source.staffRole === "chief" ||
      isLearnRole(thread.source.staffRole)
    )
      continue;
    const key = keyOf(thread.environmentId, thread.projectId);
    if (thread.source.staffRole === "lead") leads.set(key, thread);
    const at = thread.latestRun?.completedAt ?? thread.latestUserMessageAt ?? thread.updatedAt;
    if (time(at) > time(lastActive.get(key) ?? null)) lastActive.set(key, at);
    const status = resolveThreadListRowStatus(thread);
    if (status === "working" || status === "preparing" || status === "waiting")
      add({ kind: "working", thread, at: thread.latestRun?.startedAt ?? thread.updatedAt });
  }

  const stations: Record<CrewState, Array<CrewStation>> = {
    needs: [],
    working: [],
    done: [],
    asleep: [],
  };
  const counts = { needs: 0, working: 0, done: 0 };
  for (const project of projects) {
    const key = keyOf(project.environmentId, project.id);
    // Work that belongs to no project runs in the scratch one. It has a place only while it runs.
    if (project.archivedAt || (project.isScratch && !lines.has(key))) continue;
    const own = (lines.get(key) ?? []).sort(
      (left, right) =>
        STATE_ORDER[left.kind] - STATE_ORDER[right.kind] || time(right.at) - time(left.at),
    );
    for (const line of own) counts[line.kind] += 1;
    const state = own[0]?.kind ?? "asleep";
    stations[state].push({
      project,
      lead: leads.get(key),
      state,
      lines: own,
      lastActiveAt: lastActive.get(key) ?? null,
    });
  }
  // The longest wait is answered first; elsewhere the newest leads.
  stations.needs.sort((left, right) => time(left.lines[0]!.at) - time(right.lines[0]!.at));
  for (const state of ["working", "done"] as const)
    stations[state].sort((left, right) => time(right.lines[0]!.at) - time(left.lines[0]!.at));
  stations.asleep.sort((left, right) => time(right.lastActiveAt) - time(left.lastActiveAt));
  return { stations, counts };
}
