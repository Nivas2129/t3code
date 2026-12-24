import { chiefOfProject } from "@t3tools/contracts/settings";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { readmeAbout, staffOverview } from "../../../orchestration-v2/StaffOverview.ts";
import * as StaffThreads from "../../../orchestration-v2/StaffThreads.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";
import { readCaller, readChiefs } from "../../threadAccess.ts";
import { StaffToolkit } from "./tools.ts";

const unavailable = (cause: { readonly message: string }) =>
  new OrchestratorMcpFailure({ code: "orchestration_error", message: cause.message });

const handlers = {
  t3_lead_assign: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const { caller } = yield* readCaller();
      const { all, own } = yield* readChiefs(caller);
      const other = chiefOfProject(all, input.projectId);
      if (own !== undefined && other !== undefined && other !== own)
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: `That project is with the user's other Chief of Staff, ${other.name}. Tell the user to ask there.`,
        });
      const staff = yield* StaffThreads.StaffThreads;
      const orchestrator = yield* OrchestratorMcpService.OrchestratorMcpService;
      const lead = yield* staff
        .ensure({ projectId: input.projectId, modelSelection: caller?.modelSelection })
        .pipe(
          Effect.mapError(
            (error) =>
              new OrchestratorMcpFailure({ code: "invalid_request", message: error.message }),
          ),
        );
      const reportTo =
        caller === undefined
          ? ""
          : `\n\n(When it is finished or stuck, report the outcome by calling t3_thread_send yourself with threadId ${caller.id}.)`;
      return yield* orchestrator.sendToThread(scope, {
        threadId: lead.threadId,
        message: `${input.message}${reportTo}`,
        clientRequestId: input.clientRequestId,
      });
    }),
  ),
  t3_overview: McpToolAccess.readsHistory((input) =>
    Effect.gen(function* () {
      const { caller, threads, scope } = yield* readCaller();
      const projects = yield* ProjectService.ProjectService;
      // ponytail: reads every active thread's shell, as opening the app does.
      const [page, snapshot] = yield* Effect.all(
        [
          projects
            .listPage({ cursor: 0, limit: Number.MAX_SAFE_INTEGER })
            .pipe(Effect.mapError(unavailable)),
          threads.getShellSnapshot().pipe(Effect.mapError(unavailable)),
        ],
        { concurrency: 2 },
      );
      const now = yield* Clock.currentTimeMillis;
      const files = yield* FileSystem.FileSystem;
      // The chief cannot open files, and people name a project by what it is, not by its folder.
      const abouts = yield* Effect.forEach(
        page.projects,
        (project) =>
          files.readFileString(`${project.workspaceRoot}/README.md`).pipe(
            Effect.map((readme) => {
              const about = readmeAbout(readme);
              return about === undefined ? [] : [[project.id, about] as const];
            }),
            Effect.orElseSucceed(() => []),
          ),
        { concurrency: 8 },
      );
      return staffOverview({
        projects: page.projects,
        about: new Map(abouts.flat()),
        threads: snapshot.threads,
        sinceMs: now - (input.hours ?? 24) * 60 * 60 * 1_000,
        callerId: caller?.id,
        chiefs: yield* readChiefs(caller),
        linkOf: (thread) => McpInvocationContext.threadLinkFor(scope, thread.id, thread.title),
      });
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof StaffToolkit.tools>;

export const layer = McpToolAccess.toLayer(StaffToolkit, handlers);
