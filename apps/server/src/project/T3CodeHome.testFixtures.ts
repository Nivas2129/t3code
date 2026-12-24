import * as NodeSqlite from "node:sqlite";

import { MessageId, ProjectId, ProviderThreadId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  OrchestrationV2AppThreadJson,
  OrchestrationV2ConversationMessageJson,
  OrchestrationV2ProviderThreadJson,
  type OrchestrationV2AppThread,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

export const WORK = ProviderInstanceId.make("work_claude");
export const DRIVER = ProviderDriverKind.make("claudeAgent");
const at = DateTime.makeUnsafe("2026-12-24T08:00:00.000Z");

const encodeThread = Schema.encodeSync(Schema.fromJsonString(OrchestrationV2AppThreadJson));
const encodeSession = Schema.encodeSync(Schema.fromJsonString(OrchestrationV2ProviderThreadJson));
const encodeMessage = Schema.encodeSync(
  Schema.fromJsonString(OrchestrationV2ConversationMessageJson),
);

export const thread = (id: string, patch: Partial<OrchestrationV2AppThread> = {}) => {
  const threadId = ThreadId.make(id);
  return {
    createdBy: "user",
    creationSource: "web",
    id: threadId,
    projectId: ProjectId.make("p1"),
    title: `Title ${id}`,
    providerInstanceId: WORK,
    modelSelection: { instanceId: WORK, model: "claude-opus-5-6" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: "feature",
    worktreePath: null,
    linkedPullRequest: null,
    branchPullRequest: null,
    activeProviderThreadId: ProviderThreadId.make(`session-${id}`),
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    forkedFrom: null,
    createdAt: at,
    updatedAt: at,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    lastVisitedAt: null,
    deletedAt: null,
    ...patch,
  } satisfies OrchestrationV2AppThread;
};

/** T3 Code's own folder with the columns the import reads. */
export const writeT3Code = Effect.fn(function* (input: {
  readonly directory: string;
  readonly threads: ReadonlyArray<{
    readonly thread: OrchestrationV2AppThread;
    readonly root: string;
    readonly ranAt: string;
    readonly running?: boolean;
  }>;
}) {
  const path = yield* Path.Path;
  yield* Effect.sync(() => {
    const database = new NodeSqlite.DatabaseSync(path.join(input.directory, "statev2.sqlite"));
    database.exec(`
      CREATE TABLE projection_projects (project_id, workspace_root, deleted_at);
      CREATE TABLE orchestration_v2_projection_threads
        (thread_id, project_id, active_provider_thread_id, archived_at, deleted_at, payload_json);
      CREATE TABLE orchestration_v2_projection_runs (thread_id, status, requested_at, completed_at);
      CREATE TABLE orchestration_v2_projection_provider_threads (provider_thread_id, payload_json);
      CREATE TABLE orchestration_v2_projection_messages
        (message_id, thread_id, role, created_at, payload_json);`);
    for (const [index, { thread, root, ranAt, running }] of input.threads.entries()) {
      const session = ProviderThreadId.make(`session-${thread.id}`);
      database
        .prepare("INSERT INTO projection_projects VALUES (?, ?, NULL)")
        .run(`p${index}`, root);
      database
        .prepare("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, ?, NULL, NULL, ?)")
        .run(thread.id, `p${index}`, session, encodeThread(thread));
      database
        .prepare("INSERT INTO orchestration_v2_projection_runs VALUES (?, ?, ?, ?)")
        .run(thread.id, running ? "running" : "completed", ranAt, running ? null : ranAt);
      database
        .prepare("INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?)")
        .run(
          session,
          encodeSession({
            id: session,
            driver: DRIVER,
            providerInstanceId: thread.providerInstanceId ?? WORK,
            providerSessionId: null,
            appThreadId: thread.id,
            ownerNodeId: null,
            nativeThreadRef: {
              driver: DRIVER,
              nativeId: `native-${thread.id}`,
              strength: "strong",
            },
            nativeConversationHeadRef: null,
            status: "idle",
            firstRunOrdinal: 1,
            lastRunOrdinal: 1,
            handoffIds: [],
            forkedFrom: null,
            createdAt: at,
            updatedAt: at,
          }),
        );
      for (const [turn, role] of (["user", "assistant"] as const).entries()) {
        const id = MessageId.make(`${thread.id}-${turn}`);
        database
          .prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, ?, ?, ?)")
          .run(
            id,
            thread.id,
            role,
            `2026-12-24T08:0${turn}:00.000Z`,
            encodeMessage({
              createdBy: role === "user" ? "user" : "agent",
              creationSource: "web",
              id,
              threadId: thread.id,
              runId: null,
              nodeId: null,
              role,
              text: `${role} in ${thread.id}`,
              attachments: [],
              streaming: false,
              createdAt: at,
              updatedAt: at,
            }),
          );
      }
    }
    database.close();
  });
});
