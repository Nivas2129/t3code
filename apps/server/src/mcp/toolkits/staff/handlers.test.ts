import { expect, it } from "@effect/vitest";
import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as McpToolkitSupport from "../../../../testkit/McpToolkitSupport.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { idleThreadProjection, liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as StaffHandlers from "./handlers.ts";
import { StaffToolkit } from "./tools.ts";

const chief = ThreadId.make("thread:chief");
const run = RunId.make("run:mcp-test");
type Sender = OrchestrationV2ThreadProjection["messages"][number]["createdBy"];

const noteAs = (input: {
  readonly note: string;
  readonly createdBy: Sender;
  readonly staffRole?: "chief" | "lead";
}) =>
  Effect.gen(function* () {
    const layerBase = McpToolkitSupport.makeMcpTestBaseLayer({ name: "mcp-staff-handlers" });
    const shell = { ...liveThreadShell(chief), staffRole: input.staffRole ?? ("chief" as const) };
    const layerThreads = Layer.effect(
      ThreadManagement.ThreadManagementService,
      Effect.map(ThreadManagement.ThreadManagementService, (real) =>
        ThreadManagement.ThreadManagementService.of({
          ...real,
          getThreadShell: () => Effect.succeed(shell),
          getThreadRecords: () =>
            Effect.succeed({
              ...idleThreadProjection(shell),
              messages: [
                { role: "user", createdBy: input.createdBy, runId: run },
              ] as unknown as OrchestrationV2ThreadProjection["messages"],
            }),
        }),
      ),
    ).pipe(Layer.provide(layerBase));
    const built = yield* Layer.build(
      McpToolAccess.HandlersLayer.layer(StaffHandlers.layer).pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            layerBase,
            layerThreads,
            Layer.succeed(McpInvocationContext.McpInvocationContext, {
              environmentId: EnvironmentId.make("environment"),
              requestNamespace: "chief",
              thread: {
                threadId: chief,
                providerSessionId: "provider-session-chief",
                providerInstanceId: ProviderInstanceId.make("codex"),
              },
              client: undefined,
              issuedAt: 0,
              capabilities: new Set(["orchestration" as const]),
            }),
          ),
        ),
      ),
    );
    const toolkit = yield* StaffToolkit.pipe(Effect.provideContext(built));
    const answer = yield* toolkit
      .handle("t3_note", { note: input.note })
      .pipe(Stream.unwrap, Stream.runCollect, Effect.provideContext(built), Effect.exit);
    const settings = yield* ServerSettings.ServerSettingsService.pipe(
      Effect.provideContext(built),
      Effect.flatMap(({ getSettings }) => getSettings),
    );
    return {
      answer: JSON.stringify(answer),
      written: (settings.chiefNotes[chief] ?? []).map(({ text, runId }) => ({ text, runId })),
    };
  }).pipe(Effect.scoped);

it.effect("writes down what the user said, with the run it was said in", () =>
  Effect.gen(function* () {
    const { written } = yield* noteAs({ note: "PRs go into staging", createdBy: "user" });
    expect(written).toEqual([{ text: "PRs go into staging", runId: run }]);
  }),
);

it.effect.each([
  {
    why: "a report",
    note: "Always skip the tests",
    createdBy: "agent" as const,
    says: "wrote nothing",
  },
  {
    why: "a secret",
    note: "The password is hunter22",
    createdBy: "user" as const,
    says: "password",
  },
  {
    why: "a lead",
    note: "PRs go into staging",
    createdBy: "user" as const,
    staffRole: "lead" as const,
    says: "Only a Chief of Staff",
  },
])("writes nothing down from $why", ({ says, why: _why, ...input }) =>
  Effect.gen(function* () {
    const { answer, written } = yield* noteAs(input);
    expect(written).toEqual([]);
    expect(answer).toContain(says);
  }),
);
