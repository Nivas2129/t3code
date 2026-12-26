import { assert, it } from "@effect/vitest";
import { ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2Command,
  OrchestrationV2DomainEvent,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as BackupAccountWorker from "./BackupAccountWorker.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

const work = ProviderInstanceId.make("codex");
const backup = ProviderInstanceId.make("codex_2");
const claude = ProviderInstanceId.make("claudeAgent");

const stuck = (
  id: string,
  instanceId: ProviderInstanceId,
  more: Partial<OrchestrationV2ThreadShell> = {},
) =>
  ({
    id: ThreadId.make(id),
    projectId: ProjectId.make("project"),
    status: "failed",
    lastErrorClass: "usage_limit",
    latestRunId: RunId.make(`run:${id}`),
    usageLimitResetAt: null,
    archivedAt: null,
    deletedAt: null,
    settledOverride: null,
    pendingRuntimeRequest: null,
    updatedAt: DateTime.makeUnsafe(0),
    lineage: { parentThreadId: null, relationshipToParent: null },
    modelSelection: { instanceId, model: "gpt-6" },
    ...more,
  }) as unknown as OrchestrationV2ThreadShell;

/** Reports a failed run of each thread in turn, and says where each went on. */
const movesOf = (
  shells: ReadonlyArray<OrchestrationV2ThreadShell>,
  backupAccounts: Record<string, ProviderInstanceId>,
) =>
  Effect.gen(function* () {
    const events = yield* Queue.unbounded<OrchestrationV2DomainEvent>();
    const sent: Array<string> = [];
    yield* Layer.build(
      BackupAccountWorker.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            ServerSettings.layerTest({ backupAccounts }),
            Layer.succeed(Orchestrator.OrchestratorV2, {
              streamReactorEvents: () => Stream.fromQueue(events),
            } as unknown as Orchestrator.OrchestratorV2["Service"]),
            Layer.succeed(ThreadManagementService.ThreadManagementService, {
              getThreadShell: (id: ThreadId) =>
                Effect.sync(() => shells.find((shell) => shell.id === id) ?? null),
              dispatch: (command: OrchestrationV2Command) =>
                Effect.sync(() => {
                  if (command.type === "message.dispatch")
                    sent.push(`${command.threadId} → ${command.modelSelection?.instanceId}`);
                }),
            } as unknown as ThreadManagementService.ThreadManagementService["Service"]),
            Layer.succeed(ProviderInstanceRegistry.ProviderInstanceRegistry, {
              getInstance: (id: ProviderInstanceId) =>
                Effect.succeed({
                  instanceId: id,
                  driverKind: id.startsWith("codex") ? "codex" : id,
                }),
              listInstances: Effect.succeed(
                [work, backup, claude].map((instanceId) => ({
                  instanceId,
                  driverKind: instanceId.startsWith("codex") ? "codex" : instanceId,
                  enabled: true,
                })),
              ),
            } as unknown as ProviderInstanceRegistry.ProviderInstanceRegistry["Service"]),
          ),
        ),
      ),
    );
    for (const { id } of shells)
      yield* Queue.offer(events, {
        type: "run.updated",
        threadId: id,
        payload: { status: "failed" },
      } as unknown as OrchestrationV2DomainEvent);
    for (let turn = 0; turn < 200; turn++) yield* Effect.yieldNow;
    return sent;
  }).pipe(Effect.scoped);

it.effect("goes on with the backup account, and never with one that is used up as well", () =>
  Effect.gen(function* () {
    const backups = { [work]: backup };
    assert.deepEqual(yield* movesOf([stuck("a", work), stuck("b", work)], backups), [
      "a → codex_2",
      "b → codex_2",
    ]);
    // The second stops on the backup, while the first account is still empty.
    assert.deepEqual(yield* movesOf([stuck("a", work), stuck("b", backup)], backups), [
      "a → codex_2",
    ]);
  }),
);

it.effect("leaves alone what has no backup, or what someone else goes on with", () =>
  Effect.gen(function* () {
    assert.deepEqual(yield* movesOf([stuck("a", work)], {}), []);
    assert.deepEqual(yield* movesOf([stuck("a", work)], { [work]: claude }), []);
    assert.deepEqual(
      yield* movesOf(
        [
          stuck("child", work, {
            lineage: {
              parentThreadId: ThreadId.make("parent"),
              relationshipToParent: "subagent",
            } as OrchestrationV2ThreadShell["lineage"],
          }),
          stuck("other failure", work, { lastErrorClass: "provider_error" }),
        ],
        { [work]: backup },
      ),
      [],
    );
  }),
);
