import type { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { HandOver } from "@t3tools/contracts/handOver";

/** A message one thread sent another, or the server's word that a launched thread ended. */
export interface StaffMessage {
  readonly threadId: ThreadId;
  readonly runId: RunId | null;
  /** Who sent it, or which thread ended. */
  readonly fromId: ThreadId;
  readonly at: string;
}
export interface StaffRun {
  readonly id: RunId;
  readonly threadId: ThreadId;
  readonly startedAt: string;
  readonly completedAt: string | null;
}
export interface StaffLaunch {
  readonly threadId: ThreadId;
  readonly byId: ThreadId;
  readonly at: string;
}

/**
 * Who took up each request the chiefs passed on. A thread runs one turn at a time, so whatever it
 * sent or launched during a run belongs to that run.
 */
export function followHandOvers(input: {
  readonly chiefIds: ReadonlySet<ThreadId>;
  readonly staffIds: ReadonlySet<ThreadId>;
  /** Oldest first. */
  readonly messages: ReadonlyArray<StaffMessage>;
  readonly runs: ReadonlyArray<StaffRun>;
  readonly launches: ReadonlyArray<StaffLaunch>;
}): ReadonlyArray<HandOver> {
  const { chiefIds, staffIds, messages, launches } = input;
  const runAt = (threadId: ThreadId, at: string) =>
    input.runs.find(
      (run) =>
        run.threadId === threadId &&
        run.startedAt <= at &&
        (run.completedAt === null || at <= run.completedAt),
    )?.id;
  // Work of no project: the chief launches its thread itself.
  const own = launches.flatMap(({ threadId, byId, at }): ReadonlyArray<HandOver> => {
    const chiefRunId = chiefIds.has(byId) ? runAt(byId, at) : undefined;
    if (chiefRunId === undefined) return [];
    const heard = messages.findLast(
      (message) => message.threadId === byId && message.fromId === threadId,
    );
    return [
      {
        chiefId: byId,
        chiefRunId,
        staffId: threadId,
        runIds: [],
        workerIds: [threadId],
        askedAt: at,
        reportedAt: heard?.at ?? null,
      },
    ];
  });
  const passedOn = messages.flatMap((asked): ReadonlyArray<HandOver> => {
    const { threadId: staffId, fromId: chiefId } = asked;
    if (!chiefIds.has(chiefId) || !staffIds.has(staffId) || asked.runId === null) return [];
    const chiefRunId = runAt(chiefId, asked.at);
    if (chiefRunId === undefined) return [];
    const runIds = new Set([asked.runId]);
    const workerIds = new Set<ThreadId>();
    /** Whom the staff thread still waits to hear from. */
    const awaited = new Set<ThreadId>();
    const events = [
      ...launches.map(
        ({ byId, threadId, at }) => ({ kind: "launch", byId, threadId, at }) as const,
      ),
      ...messages.map(({ fromId, threadId, runId, at }) =>
        threadId === staffId
          ? ({ kind: "heard", fromId, runId, at } as const)
          : ({ kind: "sent", byId: fromId, threadId, at } as const),
      ),
    ]
      .filter(({ at }) => at >= asked.at)
      .toSorted((left, right) => left.at.localeCompare(right.at));
    let reportedAt: string | null = null;
    for (const event of events) {
      if (event.kind === "heard") {
        if (event.runId === null || !workerIds.has(event.fromId)) continue;
        runIds.add(event.runId);
        awaited.delete(event.fromId);
        continue;
      }
      if (event.byId !== staffId) continue;
      const runId = runAt(staffId, event.at);
      if (runId === undefined || !runIds.has(runId)) continue;
      if (event.threadId === chiefId) {
        reportedAt = event.at;
        // Its later runs may hear a late word from these workers next to other requests.
        if (awaited.size === 0) break;
      } else if (
        event.kind === "launch" ||
        // A later run also answers for other requests, whose workers are not this one's.
        runId === asked.runId ||
        workerIds.has(event.threadId)
      ) {
        workerIds.add(event.threadId);
        awaited.add(event.threadId);
      }
    }
    return [
      {
        chiefId,
        chiefRunId,
        staffId,
        runIds: [...runIds],
        workerIds: [...workerIds],
        askedAt: asked.at,
        reportedAt,
      },
    ];
  });
  // Between two chiefs, an answer looks like a request the other way round.
  const requests: Array<HandOver> = [];
  for (const next of passedOn) {
    const answers = requests.some(
      (request) =>
        request.chiefId === next.staffId &&
        request.staffId === next.chiefId &&
        request.runIds.includes(next.chiefRunId),
    );
    if (!answers) requests.push(next);
  }
  return [...own, ...requests];
}
