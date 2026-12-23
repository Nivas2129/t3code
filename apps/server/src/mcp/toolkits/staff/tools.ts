import {
  OrchestratorMcpClientRequestId,
  OrchestratorMcpFailure,
  OrchestratorMcpPrompt,
  OrchestratorMcpThreadSendResult,
  ProjectId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as StaffThreads from "../../../orchestration-v2/StaffThreads.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";

const LeadAssignTool = Tool.make("t3_lead_assign", {
  description:
    "Give work to a project's lead thread, created on first use. It runs the project's workers and reports back to you in a message; end your turn meanwhile. Use as Chief of Staff, or when the user names a project's lead.",
  parameters: Schema.Struct({
    projectId: ProjectId,
    message: OrchestratorMcpPrompt,
    clientRequestId: Schema.optional(OrchestratorMcpClientRequestId),
  }),
  success: OrchestratorMcpThreadSendResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    OrchestratorMcpService.OrchestratorMcpService,
    StaffThreads.StaffThreads,
  ],
})
  .annotate(Tool.Title, "Assign work to a project lead")
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const StaffToolkit = Toolkit.make(LeadAssignTool);
