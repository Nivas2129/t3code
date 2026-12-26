import {
  CommandId,
  type EnvironmentId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  type OrchestrationV2RunStatus,
  type OrchestrationV2TurnItem,
  REQUEST_STOPPED_BY_USER_REASON,
} from "@t3tools/contracts/orchestrationV2";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import * as ServerSettings from "../serverSettings.ts";
import { afterWorkWords } from "./afterWork.ts";
import { runOutcome } from "./RestartBackgroundNote.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

/** A worker's question can wait over a long weekend. */
export const NOTICE_WAIT_MS = 7 * 24 * 60 * 60 * 1_000;

export interface Launched {
  readonly callerId: ThreadId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly runId: RunId;
  readonly link: string | undefined;
}

const noticeKey = (launched: Launched, environmentId: EnvironmentId | undefined) =>
  `${environmentId ?? "here"}:${launched.threadId}:${launched.runId}`;

/** A run that stopped at its account's limit goes on with the backup account within this time. */
const TAKE_UP_WAIT = "5 seconds";

/** How the run and the work it delegated ended, or undefined after a week. */
export const awaitLaunch = Effect.fn("LaunchNotice.await")(function* (launched: Launched) {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  let runId = launched.runId;
  while (true) {
    const result = yield* threads.waitForThread({
      threadId: launched.threadId,
      runId,
      projectId: launched.projectId,
      timeoutMs: NOTICE_WAIT_MS,
      untilDelegatedWorkSettled: true,
    });
    const run = result.timedOut ? undefined : (result.resultRun ?? result.run);
    if (run?.status !== "failed") return run == null ? undefined : runOutcome(run);
    const shell = yield* threads.getThreadShell(launched.threadId);
    if (shell?.lastErrorClass === "usage_limit") yield* Effect.sleep(TAKE_UP_WAIT);
    const { runs } = yield* threads.getThreadRecords(launched.threadId, ["runs"]);
    const next = runs.find(({ manualContinuationOfRunId }) => manualContinuationOfRunId === run.id);
    if (next === undefined) return runOutcome(run);
    runId = next.id;
  }
});

/** Whether the user stopped the whole request a run was for. Nobody has to hear about it then. */
export const stoppedWithItsRequest = (item: OrchestrationV2TurnItem | null) =>
  item?.type === "run_interrupt_request" && item.message === REQUEST_STOPPED_BY_USER_REASON;

/** Tells the caller once that its launch ended. Stable ids make a second notice a replay. */
export const sendLaunchNotice = Effect.fn("LaunchNotice.send")(function* (
  launched: Launched,
  status: OrchestrationV2RunStatus | "idle",
  environmentId?: EnvironmentId,
) {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const caller = yield* threads.getThreadShell(launched.callerId);
  // An archived or deleted caller is not woken.
  if (caller === null || caller.deletedAt !== null || caller.archivedAt !== null) return;
  const stopped = status === "cancelled" || status === "interrupted";
  if (stopped && caller.staffRole !== undefined && environmentId === undefined) {
    const request = yield* threads
      .getTurnItem({
        threadId: launched.threadId,
        itemId: IdAllocator.derive.runSignalTurnItem({
          runId: launched.runId,
          signal: "interrupt-request",
        }),
      })
      .pipe(Effect.orElseSucceed(() => ({ item: null })));
    if (stoppedWithItsRequest(request.item)) return;
  }
  const afterWork =
    caller.staffRole === "lead" && status === "completed"
      ? yield* ServerSettings.ServerSettingsService.pipe(
          Effect.flatMap((service) => service.getSettings),
          Effect.map((settings) => afterWorkWords(settings.projectAfterWork[caller.projectId])),
          // The notice matters more than the rule; without it the lead asks.
          Effect.orElseSucceed(() => ""),
        )
      : "";
  const staffWords =
    caller.staffRole === undefined
      ? ""
      : `${stopped ? " The user may have stopped it: don't start it again unless they want it." : ""}${
          caller.staffRole === "lead"
            ? " If nothing else of that request is open, report to the thread that gave it to you."
            : ""
        }`;
  const key = noticeKey(launched, environmentId);
  const where = environmentId === undefined ? "" : ` environmentId ${environmentId}`;
  yield* threads.dispatch({
    type: "message.dispatch",
    commandId: CommandId.make(`server:launch-notice:${key}`),
    threadId: launched.callerId,
    messageId: MessageId.make(`message:launch-notice:${key}`),
    text: `The thread you launched, ${launched.link ?? launched.threadId}, ended: ${status}. Read it with t3_thread_read threadId ${launched.threadId}${where}.${staffWords}${afterWork}`,
    notification: {
      source: { kind: "system", launchedThreadId: launched.threadId },
      threads: [
        {
          threadId: launched.threadId,
          ...(environmentId === undefined ? {} : { environmentId }),
        },
      ],
      outcome:
        status === "completed" || status === "failed" ? status : stopped ? "cancelled" : "unknown",
      summary: `Launched thread ${status}`,
    },
    attachments: [],
    dispatchMode: { type: "queue_after_active" },
    createdBy: "agent",
    creationSource: "server",
  });
});

const OwedNotice = Schema.Struct({
  callerId: ThreadId,
  threadId: ThreadId,
  projectId: ProjectId,
  runId: RunId,
  title: Schema.String,
});

/** Runs that chief or a lead started here this week and never heard back about. */
export const readOwedNotices = Effect.fn("LaunchNotice.readOwed")(function* () {
  const sql = yield* SqlClient.SqlClient;
  const since = DateTime.formatIso(
    DateTime.subtract(yield* DateTime.now, { milliseconds: NOTICE_WAIT_MS }),
  );
  return yield* SqlSchema.findAll({
    Request: Schema.String,
    Result: OwedNotice,
    execute: (requestedSince) => sql`
      WITH staff AS (
        SELECT thread_id, project_id, json_extract(payload_json, '$.staffRole') AS role
        FROM orchestration_v2_projection_threads
        WHERE json_extract(payload_json, '$.staffRole') IS NOT NULL
          AND json_extract(payload_json, '$.archivedAt') IS NULL
          AND deleted_at IS NULL
      )
      SELECT
        staff.thread_id AS "callerId",
        threads.thread_id AS "threadId",
        threads.project_id AS "projectId",
        runs.run_id AS "runId",
        threads.title AS title
      FROM orchestration_v2_projection_runs AS runs
      JOIN orchestration_v2_projection_threads AS threads ON threads.thread_id = runs.thread_id
      JOIN staff
        ON (
          runs.ordinal = 1
          AND json_extract(threads.payload_json, '$.launchedFrom.threadId') = staff.thread_id
          AND json_extract(threads.payload_json, '$.launchedFrom.environmentId') IS NULL
        )
        OR (
          staff.role = 'lead'
          AND staff.project_id = threads.project_id
          AND EXISTS (
            SELECT 1 FROM orchestration_v2_projection_messages AS sent
            WHERE sent.run_id = runs.run_id
              AND json_extract(sent.payload_json, '$.senderThreadId') = staff.thread_id
          )
        )
      WHERE runs.requested_at >= ${requestedSince}
        AND threads.deleted_at IS NULL
        AND json_extract(threads.payload_json, '$.staffRole') IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM orchestration_v2_projection_messages AS notice
          WHERE notice.message_id =
            'message:launch-notice:here:' || threads.thread_id || ':' || runs.run_id
        )
      ORDER BY runs.requested_at
    `,
  })(since);
});

/**
 * The waits live in memory, so a quit, an update or a crash dropped them: workers finished and no
 * lead was ever woken. Run once at startup, after recovery.
 */
export const resumeOwedNotices = Effect.gen(function* () {
  const owed = yield* readOwedNotices();
  yield* Effect.forEach(
    owed,
    ({ title, ...launched }) =>
      Effect.gen(function* () {
        const notice = { ...launched, link: `"${title}"` };
        const status = yield* awaitLaunch(notice);
        if (status !== undefined) yield* sendLaunchNotice(notice, status);
      }).pipe(Effect.ignoreCause({ log: true })),
    { concurrency: "unbounded", discard: true },
  );
}).pipe(Effect.ignoreCause({ log: true }));
