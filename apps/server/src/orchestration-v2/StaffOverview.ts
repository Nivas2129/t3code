import { isLearnRole } from "@t3tools/contracts/orchestrationV2";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { repositoryGroupingKeyOf } from "@t3tools/contracts/environment";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import type { Project } from "@t3tools/contracts/project";
import { type Chief, chiefOfProject, chiefOfThread } from "@t3tools/contracts/settings";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

const MAX_THREADS = 60;
const LAST_MESSAGE_LENGTH = 280;

export const StaffOverview = Schema.Struct({
  /** Every project, or with several chiefs every one of the caller's. */
  projects: Schema.Array(
    Schema.Struct({
      projectId: ProjectId,
      title: Schema.String,
      folder: Schema.String,
      /** The first words of its README. */
      about: Schema.optional(Schema.String),
      repository: Schema.optional(Schema.String),
      leadThreadId: Schema.optional(ThreadId),
    }),
  ),
  threads: Schema.Array(
    Schema.Struct({
      threadId: ThreadId,
      /** Carries the title. */
      link: Schema.String,
      project: Schema.String,
      role: Schema.optional(Schema.Literals(["chief", "lead"])),
      /** `needs_you`, `working`, or how the latest run ended. */
      state: Schema.String,
      at: Schema.String,
      last: Schema.optional(Schema.String),
    }),
  ),
  /** Threads that matched and are not in `threads`. */
  threadsLeftOut: Schema.Number,
  /** The user's other Chiefs of Staff. Work assigned to one of their projects goes to them. */
  otherChiefs: Schema.optional(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        /** Missing until the user first writes to it. */
        threadId: Schema.optional(ThreadId),
        projects: Schema.Array(Schema.Struct({ projectId: ProjectId, title: Schema.String })),
      }),
    ),
  ),
});
export type StaffOverview = typeof StaffOverview.Type;

const ABOUT_LENGTH = 140;
/** What a README calls the project and says it is: its heading and its first line of prose. */
export function readmeAbout(readme: string): string | undefined {
  const lines = readme.split("\n").map((line) => line.trim());
  const prose = lines.find((line) => /^[*_"“]*[\p{L}\p{N}]/u.test(line));
  const heading = lines.find((line) => line.startsWith("# "))?.slice(2);
  const about = [heading, prose]
    .filter((line) => line !== undefined)
    .join(": ")
    .replaceAll(/\]\([^)]*\)|[[*_`]/g, "")
    .trim();
  return about ? about.slice(0, ABOUT_LENGTH) : undefined;
}

const stateOf = (thread: OrchestrationV2ThreadShell) => {
  if (thread.pendingRuntimeRequest !== null) return "needs_you";
  if (
    thread.activeRunId !== null ||
    thread.activityRunStatus != null ||
    backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? [])
  )
    return "working";
  return thread.status;
};

/** How a thread stands, and since when. */
export const threadStanding = (thread: OrchestrationV2ThreadShell) => ({
  state: stateOf(thread),
  at: DateTime.formatIso(
    thread.latestRunCompletedAt ?? thread.latestRunRequestedAt ?? thread.updatedAt,
  ),
});

const RANK: Readonly<Record<string, number>> = { needs_you: 0, working: 1 };

/**
 * All projects and what their threads did since `sinceMs`, in one small answer. The list tools
 * return whole records in pages: a status question took five calls and 120k tokens through them.
 */
export function staffOverview(input: {
  readonly projects: ReadonlyArray<Project>;
  readonly about?: ReadonlyMap<ProjectId, string>;
  readonly threads: ReadonlyArray<OrchestrationV2ThreadShell>;
  readonly sinceMs: number;
  /** Every chief and the one that asks, when there are several. */
  readonly chiefs?:
    | { readonly all: ReadonlyArray<Chief>; readonly own: Chief | undefined }
    | undefined;
  /** The thread that asks knows its own state. */
  readonly callerId?: ThreadId | undefined;
  readonly linkOf: (thread: OrchestrationV2ThreadShell) => string;
}): StaffOverview {
  const { all = [], own } = input.chiefs ?? {};
  const projects =
    own === undefined
      ? input.projects
      : input.projects.filter((project) => chiefOfProject(all, project.id) === own);
  const titles = new Map(input.projects.map((project) => [project.id, project.title]));
  const leads = new Map(
    input.threads
      .filter((thread) => thread.staffRole === "lead")
      .map((thread) => [thread.projectId, thread.id]),
  );
  const matching = input.threads
    .filter(
      (thread) =>
        thread.id !== input.callerId &&
        !isLearnRole(thread.staffRole) &&
        thread.lineage.relationshipToParent !== "subagent" &&
        (own === undefined || chiefOfThread(all, thread) === own),
    )
    .map((thread) => ({ thread, ...threadStanding(thread) }))
    .filter(
      ({ thread, state, at }) =>
        state in RANK || (thread.latestRunId !== null && Date.parse(at) >= input.sinceMs),
    )
    .toSorted(
      (left, right) =>
        (RANK[left.state] ?? 2) - (RANK[right.state] ?? 2) || right.at.localeCompare(left.at),
    );
  return {
    projects: projects.map((project) => ({
      projectId: project.id,
      title: project.title,
      folder: project.workspaceRoot,
      ...(input.about?.has(project.id) ? { about: input.about.get(project.id)! } : {}),
      ...(project.repositoryIdentity == null
        ? {}
        : { repository: repositoryGroupingKeyOf(project.repositoryIdentity) }),
      ...(leads.has(project.id) ? { leadThreadId: leads.get(project.id)! } : {}),
    })),
    threads: matching.slice(0, MAX_THREADS).map(({ thread, state, at }) => {
      const message = thread.latestVisibleMessage;
      const text = message?.text.replaceAll(/\s+/g, " ").trim() ?? "";
      return {
        threadId: thread.id,
        link: input.linkOf(thread),
        project: titles.get(thread.projectId) ?? thread.projectId,
        ...(thread.staffRole === "chief" || thread.staffRole === "lead"
          ? { role: thread.staffRole }
          : {}),
        state,
        at,
        ...(text === ""
          ? {}
          : {
              last: `${message?.role === "user" ? "Asked: " : ""}${text.slice(0, LAST_MESSAGE_LENGTH)}${text.length > LAST_MESSAGE_LENGTH ? "…" : ""}`,
            }),
      };
    }),
    threadsLeftOut: Math.max(0, matching.length - MAX_THREADS),
    ...(own === undefined
      ? {}
      : {
          otherChiefs: all
            .filter((chief) => chief !== own)
            .map((chief) => ({
              name: chief.name,
              ...(chief.threadId === null ? {} : { threadId: chief.threadId }),
              projects: input.projects
                .filter((project) => chiefOfProject(all, project.id) === chief)
                .map(({ id, title }) => ({ projectId: id, title })),
            })),
        }),
  };
}
