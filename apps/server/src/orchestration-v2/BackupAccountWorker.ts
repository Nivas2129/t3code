import { CommandId, MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { backupAccountFor } from "@t3tools/shared/backupAccount";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";

/** Without a reset time, as when credits run out, an account counts as used up this long. */
const UNKNOWN_RESET_MS = 60 * 60_000;
/** A backup chosen after the fact also takes up what stopped lately, not what was left for good. */
const STUCK_MAX_AGE_MS = 6 * 60 * 60_000;

const endsRun = (event: OrchestrationV2DomainEvent) =>
  (event.type === "run.updated" && event.payload.status === "failed") ||
  (event.type === "turn-item.updated" &&
    event.payload.type === "error" &&
    event.payload.failure.class === "usage_limit");

/** Stopped at the limit of its account, with nothing else in the way of going on. */
const isStuck = (thread: OrchestrationV2ThreadShell) =>
  thread.status === "failed" &&
  thread.lastErrorClass === "usage_limit" &&
  thread.latestRunId !== null &&
  thread.archivedAt === null &&
  thread.deletedAt === null &&
  thread.settledOverride !== "settled" &&
  thread.pendingRuntimeRequest === null &&
  // The parent has heard that this failed, and goes on by itself.
  thread.lineage.relationshipToParent !== "subagent" &&
  thread.delegatedFrom === undefined;

/**
 * Moves work on when an account has reached its limit: to the backup the user chose for it, with
 * the same model. Threads stay there until that account is used up as well.
 */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const threads = yield* ThreadManagement.ThreadManagementService;
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const settings = yield* ServerSettings.ServerSettingsService;
    const instances = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
    const moving = yield* Semaphore.make(1);
    const usedUpUntil = new Map<ProviderInstanceId, number>();

    const moveOn = Effect.fn("BackupAccountWorker.moveOn")(function* (
      thread: OrchestrationV2ThreadShell,
    ) {
      if (!isStuck(thread)) return;
      const now = yield* Clock.currentTimeMillis;
      const { instanceId } = thread.modelSelection;
      const reset = Date.parse(thread.usageLimitResetAt ?? "");
      usedUpUntil.set(instanceId, reset > now ? reset : now + UNKNOWN_RESET_MS);
      const { backupAccounts } = yield* settings.getSettings;
      const source = yield* instances.getInstance(instanceId);
      const known = new Map(
        (yield* instances.listInstances).map((instance) => [instance.instanceId, instance]),
      );
      const backup = backupAccountFor(
        instanceId,
        backupAccounts,
        (candidate) =>
          known.get(candidate)?.enabled === true &&
          known.get(candidate)?.driverKind === source?.driverKind &&
          (usedUpUntil.get(candidate) ?? 0) <= now,
      );
      if (backup === null || thread.latestRunId === null) return;
      const identity = `${thread.id}:${thread.latestRunId}`;
      yield* threads.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make(`backup-account:${identity}`),
        messageId: MessageId.make(`backup-account:${identity}`),
        threadId: thread.id,
        manualContinuationOfRunId: thread.latestRunId,
        modelSelection: { ...thread.modelSelection, instanceId: backup },
        text: "Continue where you left off.",
        attachments: [],
        dispatchMode: { type: "start_immediately" },
        createdBy: "agent",
        creationSource: "server",
      });
    });
    const tryMove = (thread: OrchestrationV2ThreadShell) =>
      moveOn(thread).pipe(
        moving.withPermits(1),
        Effect.catch((cause) =>
          Effect.logWarning("Could not go on with the backup account", {
            threadId: thread.id,
            cause,
          }),
        ),
      );
    const look = (threadId: ThreadId) =>
      threads.getThreadShell(threadId).pipe(
        Effect.flatMap((thread) => (thread === null ? Effect.void : tryMove(thread))),
        Effect.catch((cause) => Effect.logWarning("Could not look at a stopped thread", { cause })),
      );

    yield* forkParked(
      Stream.runForEach(orchestrator.streamReactorEvents("withTurnItems"), (event) =>
        endsRun(event) ? look(event.threadId) : Effect.void,
      ),
    );
    yield* forkParked(
      settings.streamChanges.pipe(
        Stream.map(({ backupAccounts }) => JSON.stringify(backupAccounts)),
        Stream.changes,
        Stream.filter((backups) => backups !== "{}"),
        Stream.runForEach(() =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const { threads: all } = yield* threads.getShellSnapshot();
            yield* Effect.forEach(
              all.filter(
                (thread) => now - DateTime.toEpochMillis(thread.updatedAt) < STUCK_MAX_AGE_MS,
              ),
              tryMove,
              { discard: true },
            );
          }).pipe(
            Effect.catch((cause) =>
              Effect.logWarning("Could not look for stopped threads", { cause }),
            ),
          ),
        ),
      ),
    );
  }),
);
