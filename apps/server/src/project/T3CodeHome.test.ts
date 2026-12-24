import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { DRIVER, WORK, thread, writeT3Code } from "./T3CodeHome.testFixtures.ts";
import * as T3CodeHome from "./T3CodeHome.ts";

const CLAUDE = ProviderInstanceId.make("claudeAgent");

const layer = ServerSettings.layer.pipe(
  Layer.provideMerge(ServerSecretStore.layer),
  Layer.provide(ManagedPolicy.layerTest()),
  Layer.provideMerge(SqlitePersistence.layerMemory),
  Layer.provideMerge(ServerConfig.layerTest("/workspace", { prefix: "t3-code-home-" })),
  Layer.provideMerge(Layer.merge(NodeServices.layer, NodeCrypto.layer)),
);

it.layer(NodeServices.layer)("T3CodeHome", (it) => {
  it.effect("lists the user's own chats since the cutoff, and every session T3 Code owns", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-code-" });
      const today = "2026-12-24T08:00:00.000Z";
      const main = ThreadId.make("today");
      yield* writeT3Code({
        directory,
        threads: [
          { thread: thread("today"), root: "/code/app", ranAt: today },
          { thread: thread("busy"), root: "/code/app", ranAt: today, running: true },
          { thread: thread("last-week"), root: "/code/app", ranAt: "2026-12-17T08:00:00.000Z" },
          {
            thread: thread("helper", {
              lineage: {
                parentThreadId: main,
                relationshipToParent: "subagent",
                rootThreadId: main,
              },
            }),
            root: "/code/app",
            ranAt: today,
          },
          { thread: thread("lead", { staffRole: "lead" }), root: "/code/app", ranAt: today },
        ],
      });
      const history = yield* T3CodeHome.history("2026-12-23T09:00:00.000Z").pipe(
        Effect.provideService(T3CodeHome.Location, directory),
      );
      expect(history.threads.map(({ id, running }) => [id, running]).sort()).toEqual([
        ["busy", true],
        ["today", false],
      ]);
      expect(history.sessionIds).toEqual(
        new Set(["today", "busy", "last-week", "helper", "lead"].map((id) => `native-${id}`)),
      );
      const stored = yield* T3CodeHome.readThread(history.databasePath, "today");
      expect(stored?.thread.title).toBe("Title today");
      expect(stored?.providerThread?.nativeThreadRef?.nativeId).toBe("native-today");
      expect(stored?.messages.map(({ text }) => text)).toEqual([
        "user in today",
        "assistant in today",
      ]);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("adds T3 Code's accounts with their keys and keeps what is set here", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const settings = yield* ServerSettings.ServerSettingsService;
      const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-code-" });
      const name = `provider-env-${Buffer.from(WORK).toString("base64url")}-${Buffer.from("API_KEY").toString("base64url")}`;
      yield* fileSystem.makeDirectory(path.join(directory, "secrets"));
      yield* fileSystem.writeFileString(
        path.join(directory, "secrets", `${name}.bin`),
        "their-key",
      );
      yield* fileSystem.writeFileString(
        path.join(directory, "settings.json"),
        JSON.stringify({
          favorites: [{ provider: WORK, model: "claude-opus-5-6" }],
          defaultModelSelection: { instanceId: WORK, model: "claude-opus-5-6" },
          providerInstances: {
            [CLAUDE]: { driver: DRIVER, displayName: "Theirs", usageAccess: "allowed" },
            [WORK]: {
              driver: DRIVER,
              config: { homePath: "/home/me/.claude-work" },
              environment: [{ name: "API_KEY", value: "", sensitive: true, valueRedacted: true }],
            },
          },
        }),
      );
      yield* settings.updateSettings({
        providerInstances: { [CLAUDE]: { driver: DRIVER, displayName: "Mine" } },
      });
      yield* Effect.gen(function* () {
        expect((yield* T3CodeHome.setup).agents.map(({ instanceId }) => instanceId)).toEqual([
          CLAUDE,
          WORK,
        ]);
        yield* T3CodeHome.importSetup;
        expect(yield* T3CodeHome.setup).toEqual({ found: true, agents: [] });
      }).pipe(Effect.provideService(T3CodeHome.Location, directory));

      const saved = yield* settings.getSettings;
      expect(saved.providerInstances[CLAUDE]).toMatchObject({
        displayName: "Mine",
        usageAccess: "allowed",
      });
      expect(saved.providerInstances[WORK]?.environment?.[0]).toMatchObject({
        name: "API_KEY",
        value: "their-key",
      });
      expect(saved.defaultModelSelection?.instanceId).toBe(WORK);
      const { settingsPath } = yield* ServerConfig.ServerConfig;
      expect(yield* fileSystem.readFileString(settingsPath)).not.toContain("their-key");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );
});
