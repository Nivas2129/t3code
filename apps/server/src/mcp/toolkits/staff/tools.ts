import { ProjectId, TrimmedNonEmptyString } from "@t3tools/contracts/baseSchemas";
import { CHIEF_CARD_REPLY_LIMIT, ChiefCardTask, MergeNote } from "@t3tools/contracts/chiefCard";
import {
  clampedPositiveInt,
  OrchestratorMcpClientRequestId,
  OrchestratorMcpFailure,
  OrchestratorMcpPrompt,
  OrchestratorMcpThreadSendResult,
} from "@t3tools/contracts/orchestratorMcp";
import { MachineJobActInput } from "@t3tools/contracts/machineJobs";
import { CHIEF_NOTE_MAX_CHARS } from "@t3tools/contracts/settings";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as MachineJobs from "../../../jobs/MachineJobs.ts";
import * as ChiefCards from "../../../orchestration-v2/ChiefCards.ts";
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

const CardTool = Tool.make("t3_card", {
  description:
    "Chief of Staff only. Puts one task's card in front of the user, above their text box, where it stays until they deal with it; they may not read the chat. `needs_answer`: only their word moves it on. `needs_action`: only something they do. `news`: finished work they get something from, or a problem they should know of; never progress, and never that work was passed on. `settled`: nothing left for them, takes the card away. The same `task` replaces its card. A merged change that people can't use yet, because it waits for a deploy or an app release, is not settled: keep it as `news` that says so. A pull request that only has to be merged needs no card and no question, however many there are: they have a merge list for those, see `t3_merge_list`.",
  parameters: Schema.Struct({
    task: ChiefCardTask.annotate({ description: "Short name of the task, kept for its life." }),
    state: Schema.Literals(["needs_answer", "needs_action", "news", "settled"]),
    title: TrimmedNonEmptyString.check(Schema.isMaxLength(140)).annotate({
      description:
        "What they must say or do, or what happened, in under 60 characters. No Markdown, no project name: the card shows that.",
    }),
    line: Schema.Trim.check(Schema.isMaxLength(400)).annotate({
      description: "What they need to know for it, in under 160 characters. No Markdown.",
    }),
    projectId: Schema.optional(ProjectId),
    pullRequest: Schema.optional(
      TrimmedNonEmptyString.check(Schema.isMaxLength(500), Schema.isPattern(/^https?:\/\//)),
    ).annotate({
      description:
        "URL, only when merging it is the next step: ready, with nothing left to settle first. The card then has a Merge button for the user and stays until the change is live, so don't also offer it in `replies`.",
    }),
    replies: Schema.optional(
      Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(60))).check(
        Schema.isMaxLength(CHIEF_CARD_REPLY_LIMIT),
      ),
    ).annotate({
      description: "For `needs_answer`: answers they would likely give, sent to you as typed.",
    }),
  }),
  success: Schema.Struct({
    /** Every card the user still has from this chief. */
    open: Schema.Array(
      Schema.Struct({ task: Schema.String, state: Schema.String, title: Schema.String }),
    ),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ChiefCards.ChiefCards,
  ],
})
  .annotate(Tool.Title, "Put a task in front of the user")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromAllButChiefs);

const NoteTool = Tool.make("t3_note", {
  description:
    'Chief of Staff only. Your notebook: what the user told you to keep to, which reaches you as `external_notebook` for good, long after this chat is summarized. Write down a lasting rule, preference or fact when they state one ("always", "never", "from now on", who or what something is), also inside another request. Not what one request needs, how work stands, or your own ideas. Works only in a turn the user wrote in. Never a password or key. They see each note and can undo it, so don\'t announce it at length.',
  parameters: Schema.Struct({
    note: Schema.optional(
      TrimmedNonEmptyString.check(Schema.isMaxLength(CHIEF_NOTE_MAX_CHARS)),
    ).annotate({
      description:
        "One rule or fact, short, in the user's sense and language, clear without this chat. Leave out to take out the note in `replaces`.",
    }),
    replaces: Schema.optional(TrimmedNonEmptyString).annotate({
      description: "The [id] of the note this changes or contradicts.",
    }),
    projectId: Schema.optional(ProjectId).annotate({
      description: "When it is about one project only: its lead is sent the note with every job.",
    }),
  }),
  success: Schema.Struct({ notebook: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ServerSettings.ServerSettingsService,
  ],
})
  .annotate(Tool.Title, "Write in the notebook")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromAllButChiefs);

const MergeListTool = Tool.make("t3_merge_list", {
  description:
    "Chief of Staff and leads only. The user merges from one list above their text box, which holds every open pull request linked to a thread, in a safe order, with its checks. Say here what its page doesn't: what it brings, what could go wrong, what it waits for. Call it once a pull request is open, and again when any of that changes; each call replaces what was said about those it names. Then don't ask the user whether to merge.",
  parameters: Schema.Struct({
    pullRequests: Schema.Array(
      Schema.Struct({
        url: MergeNote.fields.url,
        gain: MergeNote.fields.gain.annotate({
          description:
            "What people who use the project get from it, in under 80 characters, with a measured number if there is one. No Markdown.",
        }),
        risk: MergeNote.fields.risk.annotate({
          description:
            "high: money, sign-in, data or a migration could break, or it is hard to undo. low: a revert undoes it.",
        }),
        after: Schema.optional(MergeNote.fields.after).annotate({
          description: "URLs of pull requests that must be merged first.",
        }),
        waitsFor: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(120))).annotate({
          description:
            "What must still happen before a merge is safe, such as a test on a phone, in under 60 characters. Leave out when it is ready.",
        }),
        afterMerge: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(160))).annotate({
          description:
            "What the user must do themselves after the merge for it to work, such as deploy, restart a service, set a key or run a migration, in the right order, in under 120 characters. It stays in front of them until they tick it. Leave out when a merge is all.",
        }),
      }),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(30)),
  }),
  success: Schema.Struct({
    /** Linked to no thread, so the user's list doesn't have them. */
    notListed: Schema.Array(Schema.String),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ChiefCards.ChiefCards,
  ],
})
  .annotate(Tool.Title, "Update the merge list")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromAllButStaff);

const JobsTool = Tool.make("t3_jobs", {
  description:
    "Chief of Staff and leads only. Builds and tests of every project, which take turns on this computer: what runs, what waits in line, and for what. Without input it only looks. Move, stop or hold jobs when the user asks for it, or when another job must not wait for one.",
  parameters: Schema.Struct({
    job: Schema.optional(MachineJobActInput).annotate({
      description:
        "first: goes next. start: starts now, however busy the computer is. stop: ends it, or takes it out of the line.",
    }),
    hold: Schema.optional(Schema.Boolean).annotate({
      description: "true keeps every new job from starting until false; those that run go on.",
    }),
  }),
  success: Schema.Struct({
    held: Schema.Boolean,
    waitsFor: Schema.NullOr(Schema.String),
    jobs: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        title: Schema.String,
        state: Schema.Literals(["running", "waiting"]),
        since: Schema.String,
        thread: Schema.NullOr(Schema.String),
      }),
    ),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    MachineJobs.MachineJobs,
  ],
})
  .annotate(Tool.Title, "Builds and tests on this computer")
  .annotate(Tool.Destructive, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromAllButStaff);

export const StaffToolkit = Toolkit.make(
  LeadAssignTool,
  OverviewTool,
  CardTool,
  MergeListTool,
  NoteTool,
  JobsTool,
);
