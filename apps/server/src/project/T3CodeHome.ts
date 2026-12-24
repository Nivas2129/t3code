import * as NodeSqlite from "node:sqlite";

import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  OrchestrationV2AppThreadJson,
  OrchestrationV2ConversationMessageJson,
  OrchestrationV2ProviderThreadJson,
} from "@t3tools/contracts/orchestrationV2";
import type { AgentSetup } from "@t3tools/contracts/agentSessions";
import { ServerSettings, type ServerSettingsPatch } from "@t3tools/contracts/settings";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { fromLenientJson } from "@t3tools/shared/schemaJson";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import * as ServerSettingsService from "../serverSettings.ts";
import { mapSettingsSecrets } from "../settingsSecrets.ts";

const decodeThread = Schema.decodeUnknownOption(
  Schema.fromJsonString(OrchestrationV2AppThreadJson),
);
const decodeProviderThread = Schema.decodeUnknownOption(
  Schema.fromJsonString(OrchestrationV2ProviderThreadJson),
);
const decodeMessage = Schema.decodeUnknownOption(
  Schema.fromJsonString(OrchestrationV2ConversationMessageJson),
);
const decodeSettings = Schema.decodeUnknownEffect(fromLenientJson(ServerSettings));

class T3CodeReadError extends Schema.TaggedError<T3CodeReadError>()("T3CodeReadError", {
  path: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Could not read T3 Code's data at ${this.path}.`;
  }
}

/** Where T3 Code keeps its data; null means its usual place. Tests point it away from the real one. */
export const Location = Context.Reference<string | null>("t3/project/T3CodeHome/Location", {
  defaultValue: () => null,
});

/** T3 Code's own data folder on this computer, or null when there is none or it is this app's. */
const stateDir = Effect.gen(function* () {
  const path = yield* Path.Path;
  const fileSystem = yield* FileSystem.FileSystem;
  const config = yield* ServerConfig.ServerConfig;
  const directory =
    (yield* Location) ?? path.join(yield* HostProcess.HomeDirectory, ".t3", "userdata");
  const resolve = (target: string) =>
    fileSystem.realPath(target).pipe(Effect.orElseSucceed(() => target));
  if ((yield* resolve(directory)) === (yield* resolve(config.stateDir))) return null;
  const exists = yield* fileSystem.exists(directory).pipe(Effect.orElseSucceed(() => false));
  return exists ? directory : null;
});

/** Runs one read against T3 Code's live database, which may be open and in use. */
const readDatabase = <A>(databasePath: string, read: (database: NodeSqlite.DatabaseSync) => A) =>
  Effect.try({
    try: () => {
      const database = new NodeSqlite.DatabaseSync(databasePath, { readOnly: true });
      try {
        database.exec("PRAGMA busy_timeout = 1000");
        return read(database);
      } finally {
        database.close();
      }
    },
    catch: (cause) => new T3CodeReadError({ path: databasePath, cause }),
  });

// Sub-agents and staff belong to another thread's work, so they are never chats of their own.
const RECENT_THREADS = `
  WITH recent AS (
    SELECT thread_id,
      MAX(MAX(requested_at, COALESCE(completed_at, ''))) AS active_at,
      MAX(completed_at IS NULL AND status NOT IN ('cancelled', 'rolled_back')) AS running
    FROM orchestration_v2_projection_runs GROUP BY thread_id HAVING active_at >= ?
  )
  SELECT threads.thread_id AS id, projects.workspace_root AS root, recent.active_at AS activeAt,
    recent.running AS running
  FROM recent
  JOIN orchestration_v2_projection_threads AS threads ON threads.thread_id = recent.thread_id
  JOIN projection_projects AS projects ON projects.project_id = threads.project_id
  WHERE threads.deleted_at IS NULL AND threads.archived_at IS NULL AND projects.deleted_at IS NULL
    AND COALESCE(json_extract(threads.payload_json, '$.lineage.relationshipToParent'), '') <> 'subagent'
    AND json_extract(threads.payload_json, '$.staffRole') IS NULL
  ORDER BY recent.active_at DESC`;

export interface RecentThread {
  readonly id: string;
  readonly root: string;
  readonly activeAt: string;
  readonly running: boolean;
}

export interface History {
  readonly databasePath: string;
  readonly threads: ReadonlyArray<RecentThread>;
  /** Every agent session a T3 Code thread owns: those chats come from T3 Code, not the agent. */
  readonly sessionIds: ReadonlySet<string>;
}

const EMPTY_HISTORY: History = { databasePath: "", threads: [], sessionIds: new Set() };

/** T3 Code threads that ran since `since`. Empty without T3 Code or when its data is unreadable. */
export const history = Effect.fn("T3CodeHome.history")(function* (since: string) {
  const directory = yield* stateDir;
  if (directory === null) return EMPTY_HISTORY;
  const path = yield* Path.Path;
  const databasePath = path.join(directory, "statev2.sqlite");
  // Chats without a project live in T3 Code's own folder and stay there.
  const own = `${path.dirname(directory)}${path.sep}`;
  return yield* readDatabase(databasePath, (database): History => ({
    databasePath,
    threads: database
      .prepare(RECENT_THREADS)
      .all(since)
      .flatMap((row) =>
        String(row.root).startsWith(own)
          ? []
          : [
              {
                id: String(row.id),
                root: String(row.root),
                activeAt: String(row.activeAt),
                running: row.running === 1,
              },
            ],
      ),
    sessionIds: new Set(
      database
        .prepare(
          `SELECT json_extract(payload_json, '$.nativeThreadRef.nativeId') AS id
           FROM orchestration_v2_projection_provider_threads`,
        )
        .all()
        .flatMap(({ id }) => (typeof id === "string" ? [id] : [])),
    ),
  })).pipe(
    Effect.catch((cause) =>
      Effect.logWarning("Could not read T3 Code's threads", { cause }).pipe(
        Effect.as(EMPTY_HISTORY),
      ),
    ),
  );
});

/** One thread as T3 Code stored it, or null when this version cannot read it. */
export const readThread = Effect.fn("T3CodeHome.readThread")(function* (
  databasePath: string,
  threadId: string,
) {
  const rows = yield* readDatabase(databasePath, (database) => {
    const thread = database
      .prepare(
        `SELECT payload_json AS payload, active_provider_thread_id AS providerThreadId
         FROM orchestration_v2_projection_threads WHERE thread_id = ?`,
      )
      .get(threadId);
    return {
      thread: thread?.payload,
      providerThread: database
        .prepare(
          `SELECT payload_json AS payload FROM orchestration_v2_projection_provider_threads
           WHERE provider_thread_id = ?`,
        )
        .get(thread?.providerThreadId ?? null)?.payload,
      messages: database
        .prepare(
          `SELECT payload_json AS payload FROM orchestration_v2_projection_messages
           WHERE thread_id = ? AND role IN ('user', 'assistant') ORDER BY created_at, message_id`,
        )
        .all(threadId)
        .map(({ payload }) => payload),
    };
  });
  const thread = decodeThread(rows.thread);
  if (thread._tag === "None") return null;
  const providerThread = decodeProviderThread(rows.providerThread);
  return {
    thread: thread.value,
    providerThread: providerThread._tag === "None" ? null : providerThread.value,
    messages: rows.messages.flatMap((payload) => {
      const message = decodeMessage(payload);
      return message._tag === "None" || message.value.text.trim() === "" ? [] : [message.value];
    }),
  };
});

/** T3 Code's agent accounts and model choices, with their saved keys. Null when there are none. */
const readSetup = Effect.gen(function* () {
  const directory = yield* stateDir;
  if (directory === null) return null;
  const path = yield* Path.Path;
  const fileSystem = yield* FileSystem.FileSystem;
  const settingsPath = path.join(directory, "settings.json");
  const settings = yield* fileSystem.readFileString(settingsPath).pipe(
    Effect.flatMap(decodeSettings),
    Effect.catch((cause) =>
      Effect.logWarning("Could not read T3 Code's settings", { settingsPath, cause }).pipe(
        Effect.as(null),
      ),
    ),
  );
  return settings === null ? null : { settings, secretsDir: path.join(directory, "secrets") };
});

/** What T3 Code's setup adds here: anything already chosen in this app stays as it is. */
const missingSetup = (
  theirs: ServerSettings,
  ours: ServerSettings,
): Pick<
  ServerSettingsPatch,
  | "providerInstances"
  | "favorites"
  | "providerModelPreferences"
  | "defaultModelSelection"
  | "fallbackModelSelection"
> => {
  const added = Object.entries(theirs.providerInstances).filter(([id, instance]) => {
    const existing = ours.providerInstances[ProviderInstanceId.make(id)];
    return (
      existing === undefined ||
      (existing.driver === instance.driver &&
        Object.keys(instance).some((key) => !(key in existing)))
    );
  });
  return {
    ...(added.length === 0
      ? {}
      : {
          providerInstances: {
            ...ours.providerInstances,
            ...Object.fromEntries(
              added.map(([id, instance]) => [
                id,
                { ...instance, ...ours.providerInstances[ProviderInstanceId.make(id)] },
              ]),
            ),
          },
        }),
    ...(ours.favorites === null && theirs.favorites !== null
      ? { favorites: theirs.favorites }
      : {}),
    ...(ours.providerModelPreferences === null && theirs.providerModelPreferences !== null
      ? { providerModelPreferences: theirs.providerModelPreferences }
      : {}),
    ...(ours.defaultModelSelection === null && theirs.defaultModelSelection !== null
      ? { defaultModelSelection: theirs.defaultModelSelection }
      : {}),
    ...(ours.fallbackModelSelection === null && theirs.fallbackModelSelection !== null
      ? { fallbackModelSelection: theirs.fallbackModelSelection }
      : {}),
  };
};

/** The agent accounts T3 Code has on this computer that are not set up the same way here yet. */
export const setup = Effect.gen(function* () {
  const found = yield* readSetup;
  if (found === null) return { found: false, agents: [] } satisfies AgentSetup;
  const ours = yield* (yield* ServerSettingsService.ServerSettingsService).getSettings;
  const patch = missingSetup(found.settings, ours);
  if (Object.keys(patch).length === 0) return { found: true, agents: [] } satisfies AgentSetup;
  return {
    found: true,
    agents: Object.entries(found.settings.providerInstances).flatMap(([id, instance]) =>
      instance.enabled === false
        ? []
        : [
            {
              instanceId: ProviderInstanceId.make(id),
              driver: instance.driver,
              ...(instance.displayName === undefined ? {} : { displayName: instance.displayName }),
            },
          ],
    ),
  } satisfies AgentSetup;
}).pipe(Effect.withSpan("T3CodeHome.setup"));

/** Copies that setup here. Keys go from T3 Code's secret files into this app's own. */
export const importSetup = Effect.gen(function* () {
  const found = yield* readSetup;
  const service = yield* ServerSettingsService.ServerSettingsService;
  if (found === null) return;
  const path = yield* Path.Path;
  const fileSystem = yield* FileSystem.FileSystem;
  const names = new Set<string>();
  mapSettingsSecrets(found.settings, (secret) => {
    if (secret.redacted) names.add(secret.secretName);
    return secret;
  });
  const saved = new Map<string, string>();
  for (const name of names) {
    const value = yield* fileSystem
      .readFileString(path.join(found.secretsDir, `${name}.bin`))
      .pipe(Effect.orElseSucceed(() => ""));
    saved.set(name, value);
  }
  const settings = mapSettingsSecrets(found.settings, (secret) =>
    secret.redacted ? { value: saved.get(secret.secretName) ?? "", redacted: false } : secret,
  );
  const patch = missingSetup(settings, yield* service.getSettings);
  if (Object.keys(patch).length > 0) yield* service.updateSettings(patch);
}).pipe(Effect.withSpan("T3CodeHome.importSetup"));
