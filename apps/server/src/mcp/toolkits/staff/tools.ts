import { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  clampedPositiveInt,
  OrchestratorMcpClientRequestId,
  OrchestratorMcpFailure,
  OrchestratorMcpPrompt,
  OrchestratorMcpThreadSendResult,
} from "@t3tools/contracts/orchestratorMcp";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import { StaffOverview } from "../../../orchestration-v2/StaffOverview.ts";
import * as StaffThreads from "../../../orchestration-v2/StaffThreads.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";

const LeadAssignTool = Tool.make("t3_lead_assign", {
  description:
    "Give work to a project's lead thread, created on first use. It runs the project's workers and reports back to you in a message; end your turn meanwhile. A project of another Chief of Staff goes to that Chief, who tells the user. Use as Chief of Staff, or when the user names a project's lead.",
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
    ServerSettings.ServerSettingsService,
  ],
})
  .annotate(Tool.Title, "Assign work to a project lead")
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const OverviewTool = Tool.make("t3_overview", {
  description:
    "Every project (id, folder, repository, lead) and its recent threads (state, time, last message), needs-you first. Start here for status or to pick a project.",
  parameters: Schema.Struct({
    /** How far back finished work goes. Work that runs or waits for the user is always in. */
    hours: Schema.optional(clampedPositiveInt(24 * 31)),
  }),
  success: StaffOverview,
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
    FileSystem.FileSystem,
    ServerSettings.ServerSettingsService,
  ],
})
  .annotate(Tool.Title, "Overview of projects and recent work")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const StaffToolkit = Toolkit.make(LeadAssignTool, OverviewTool);
