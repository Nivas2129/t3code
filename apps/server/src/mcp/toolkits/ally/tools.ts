import { AllyId, ALLY_MESSAGE_MAX_CHARS } from "@t3tools/contracts/ally";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as Allies from "../../../ally/Allies.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const AllySendTool = Tool.make("t3_ally_send", {
  description:
    "Chief of Staff only. Write to another person the user has linked with; their Chief of Staff gets it once they allow it. `ally`: name or id. What seems private is held for the user to allow. The answer arrives here as a message.",
  parameters: Schema.Struct({
    ally: Schema.String,
    message: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(ALLY_MESSAGE_MAX_CHARS)),
    replyTo: Schema.optional(Schema.String),
  }),
  success: Schema.Struct({ allyId: AllyId, messageId: Schema.String, next: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    Allies.Allies,
  ],
})
  .annotate(Tool.Title, "Write to an ally")
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const AllyToolkit = Toolkit.make(AllySendTool);
