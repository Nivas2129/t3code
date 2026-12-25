import { CommandId, type ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { type Chief, ClaudeSettings } from "@t3tools/contracts/settings";
import type { OrchestrationV2StaffRole } from "@t3tools/contracts/orchestrationV2";
import type { StaffThreadEnsureInput, StaffThreadEnsureResult } from "@t3tools/contracts/project";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { claudeHelperModel } from "../provider/claudeDelegation.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ThreadLaunchService from "./ThreadLaunchService.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

const decodeClaudeSettings = Schema.decodeUnknownOption(ClaudeSettings);

export class StaffThreadError extends Schema.TaggedError<StaffThreadError>()("StaffThreadError", {
  reason: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.reason;
  }
}

export class StaffThreads extends Context.Service<
  StaffThreads,
  {
    /**
     * The chief, or the lead of `projectId`, created idle when there is none. An archived one is
     * left alone and replaced, so archiving is how a user starts over.
     */
    readonly ensure: (
      input: StaffThreadEnsureInput,
    ) => Effect.Effect<StaffThreadEnsureResult, StaffThreadError>;
    /** A new teacher, for one subject, on the account and model of the named chief. */
    readonly openTeacher: (input: {
      readonly title: string;
      readonly chiefId: string | undefined;
      readonly modelSelection: ModelSelection | undefined;
    }) => Effect.Effect<ThreadId, StaffThreadError>;
    /** Someone to find and read sources for a teacher, on the same account. */
    readonly openReader: (input: {
      readonly title: string;
      readonly teacherId: ThreadId;
    }) => Effect.Effect<ThreadId, StaffThreadError>;
  }
>()("t3/orchestration-v2/StaffThreads") {}

const make = Effect.gen(function* () {
  const managedFolders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const projects = yield* ProjectService.ProjectService;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const launches = yield* ThreadLaunchService.ThreadLaunchService;
  const random = yield* SecureRandom.SecureRandom;
  const locks = yield* KeyedLock.make<ProjectId | "chief">();

  const fail = (reason: string) => (cause: unknown) => new StaffThreadError({ reason, cause });

  const create = Effect.fn("StaffThreads.create")(function* (input: {
    readonly staffRole: OrchestrationV2StaffRole;
    readonly projectId: ProjectId;
    readonly modelSelection: ModelSelection | undefined;
    readonly chief?: Chief | undefined;
    readonly title?: string;
    /** Used whatever the settings say. */
    readonly exactModel?: ModelSelection;
  }) {
    const project = yield* projects.getById(input.projectId).pipe(
      Effect.mapError(fail("Could not read the project.")),
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.fail(new StaffThreadError({ reason: "The project was not found." })),
          onSome: Effect.succeed,
        }),
      ),
    );
    const { settings } = yield* serverSettings.getSettings.pipe(
      Effect.map((current) => resolveProjectSettings(current, project.id, project)),
      Effect.mapError(fail("Could not read the project's settings.")),
    );
    const modelSelection =
      input.exactModel ??
      resolveNewThreadModelSelection({
        defaultSelection: input.chief?.modelSelection ?? settings.defaultModelSelection,
        fallbackSelection: settings.fallbackModelSelection,
        providers: yield* providerRegistry.getProviders,
        settings,
        projectId: project.id,
        now: DateTime.toEpochMillis(yield* DateTime.now),
      }).selection ??
      input.modelSelection;
    if (modelSelection === undefined) {
      return yield* new StaffThreadError({ reason: "Choose a default model in Settings first." });
    }
    const id = yield* random.uuidV7();
    const threadId = ThreadId.make(id);
    yield* launches
      .launch({
        commandId: CommandId.make(`server:staff-thread:${id}`),
        threadId,
        projectId: project.id,
        title:
          input.title ??
          (input.staffRole === "lead"
            ? `${project.title} lead`
            : input.chief === undefined
              ? "Chief of Staff"
              : `${input.chief.name} Chief of Staff`),
        titleRenamed: true,
        modelSelection,
        runtimeMode: settings.defaultRuntimeMode,
        interactionMode: "default",
        workspaceStrategy: { type: "root" },
        createdBy: "user",
        creationSource: "server",
        staffRole: input.staffRole,
      })
      .pipe(Effect.mapError(fail("Could not create the thread.")));
    return { threadId, projectId: project.id };
  });

  const rememberChiefThread = Effect.fn("StaffThreads.rememberChiefThread")(
    function* (chiefId: string, threadId: ThreadId) {
      // Read again: the user can rename a chief while its thread is made.
      const { chiefs } = yield* serverSettings.getSettings;
      yield* serverSettings.updateSettings({
        chiefs: chiefs.map((chief) => (chief.id === chiefId ? { ...chief, threadId } : chief)),
      });
    },
    Effect.mapError(fail("Could not save the Chief of Staff's thread.")),
  );

  const scratchProjectId = managedFolders.ensureScratchProject.pipe(
    Effect.map(({ projectId }) => projectId),
    Effect.mapError((cause) => new StaffThreadError({ reason: cause.message, cause })),
  );

  const openTeacher: StaffThreads["Service"]["openTeacher"] = Effect.fn("StaffThreads.openTeacher")(
    function* ({ title, chiefId, modelSelection }) {
      const { chiefs } = yield* serverSettings.getSettings.pipe(
        Effect.mapError(fail("Could not read the settings.")),
      );
      const { threadId } = yield* create({
        staffRole: "teacher",
        projectId: yield* scratchProjectId,
        modelSelection,
        chief: chiefs.find(({ id }) => id === chiefId) ?? chiefs[0],
        title,
      });
      return threadId;
    },
  );

  const openReader: StaffThreads["Service"]["openReader"] = Effect.fn("StaffThreads.openReader")(
    function* ({ title, teacherId }) {
      const projectId = yield* scratchProjectId;
      const { threads: active } = yield* threads
        .getShellSnapshot({ projectId })
        .pipe(Effect.mapError(fail("Could not read the teacher's thread.")));
      const teacher = active.find(({ id }) => id === teacherId)?.modelSelection;
      if (teacher === undefined)
        return yield* new StaffThreadError({ reason: "This lesson was put away." });
      const { providerInstances } = yield* serverSettings.getSettings.pipe(
        Effect.mapError(fail("Could not read the settings.")),
      );
      const provider = (yield* providerRegistry.getProviders).find(
        ({ instanceId }) => instanceId === teacher.instanceId,
      );
      // Reading is much text and routine work, which the cheaper model does well.
      const helper =
        provider?.driver === "claudeAgent"
          ? claudeHelperModel(
              Option.getOrUndefined(
                decodeClaudeSettings(providerInstances[teacher.instanceId]?.config ?? {}),
              ),
              teacher.model,
            )
          : undefined;
      const cheaper =
        helper === undefined
          ? undefined
          : provider?.models.find(({ isCustom, slug }) => !isCustom && slug.includes(helper))?.slug;
      const { threadId } = yield* create({
        staffRole: "reader",
        projectId,
        modelSelection: undefined,
        title,
        exactModel:
          cheaper === undefined ? teacher : { instanceId: teacher.instanceId, model: cheaper },
      });
      return threadId;
    },
  );

  const ensure: StaffThreads["Service"]["ensure"] = Effect.fn("StaffThreads.ensure")(
    function* (input) {
      const staffRole = input.projectId === undefined ? "chief" : "lead";
      return yield* locks.withLock(
        input.projectId ?? "chief",
        Effect.gen(function* () {
          const projectId = input.projectId ?? (yield* scratchProjectId);
          // ponytail: reads every active shell of the project; index the role if projects get huge.
          const { threads: active } = yield* threads
            .getShellSnapshot({ projectId })
            .pipe(Effect.mapError(fail("Could not read the project's threads.")));
          const { chiefs } = yield* serverSettings.getSettings.pipe(
            Effect.mapError(fail("Could not read the settings.")),
          );
          const chief =
            staffRole === "lead"
              ? undefined
              : input.chiefId === undefined
                ? chiefs[0]
                : chiefs.find(({ id }) => id === input.chiefId);
          if (staffRole === "chief" && input.chiefId !== undefined && chief === undefined)
            return yield* new StaffThreadError({ reason: "That Chief of Staff no longer exists." });
          const existing = active.find(
            (thread) =>
              thread.staffRole === staffRole &&
              (chief === undefined || thread.id === chief.threadId),
          );
          if (existing !== undefined) return { threadId: existing.id, projectId };
          const created = yield* create({
            staffRole,
            projectId,
            modelSelection: input.modelSelection,
            chief,
          });
          if (chief !== undefined) yield* rememberChiefThread(chief.id, created.threadId);
          return created;
        }),
      );
    },
  );

  return StaffThreads.of({ ensure, openTeacher, openReader });
});

export const layer = Layer.effect(StaffThreads, make);
