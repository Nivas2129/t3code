import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as StaffThreads from "../../../orchestration-v2/StaffThreads.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";
import { readCaller } from "../../threadAccess.ts";
import { StaffToolkit } from "./tools.ts";

const handlers = {
  t3_lead_assign: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const { caller } = yield* readCaller();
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
} satisfies McpToolAccess.Handlers<typeof StaffToolkit.tools>;

export const layer = McpToolAccess.toLayer(StaffToolkit, handlers);
