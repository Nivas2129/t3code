import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import { notebookText, projectNotes, writeNote } from "@t3tools/shared/chiefNotebook";
import { mergeBacklogWords, pullRequestPage } from "@t3tools/shared/mergeList";
import { secretIn } from "@t3tools/shared/privateText";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";

import * as Allies from "../../../ally/Allies.ts";
import * as MachineJobs from "../../../jobs/MachineJobs.ts";
import * as ChiefCards from "../../../orchestration-v2/ChiefCards.ts";
import { readmeAbout, staffOverview } from "../../../orchestration-v2/StaffOverview.ts";
import { pullRequestBaseWords } from "../../../orchestration-v2/afterWork.ts";
import { assignmentRoute } from "../../../orchestration-v2/assignmentRoute.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as StaffThreads from "../../../orchestration-v2/StaffThreads.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as OrchestratorMcpService from "../../OrchestratorMcpService.ts";
import { readCaller, readChiefs } from "../../threadAccess.ts";
import { StaffToolkit } from "./tools.ts";

const unavailable = (cause: { readonly message: string }) =>
  new OrchestratorMcpFailure({ code: "orchestration_error", message: cause.message });

/** An agent can write several notes at once, and each write replaces the list. */
const writing = Semaphore.makeUnsafe(1);

const handlers = {
  t3_lead_assign: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const { caller } = yield* readCaller();
      const { all, own } = yield* readChiefs(caller);
      const staff = yield* StaffThreads.StaffThreads;
      const orchestrator = yield* OrchestratorMcpService.OrchestratorMcpService;
      const allies = yield* Effect.serviceOption(Allies.Allies);
      const route = assignmentRoute({
        all,
        own,
        projectId: input.projectId,
        callerId: caller?.id,
        message: input.message,
        unseen:
          caller !== undefined &&
          Option.isSome(allies) &&
          (yield* allies.value.fence(caller.id).pipe(Effect.mapError(unavailable))) !== null,
      });
      const target = yield* staff
        .ensure(
          route.chiefId === undefined
            ? {
                projectId: input.projectId,
                modelSelection: route.modelSelection ?? caller?.modelSelection,
              }
            : { chiefId: route.chiefId },
        )
        .pipe(
          Effect.mapError(
            (error) =>
              new OrchestratorMcpFailure({ code: "invalid_request", message: error.message }),
          ),
        );
      // The lead reads its standing rule only once work has ended, when a pull request may be open.
      const standing =
        route.chiefId === undefined
          ? yield* ServerSettings.ServerSettingsService.pipe(
              Effect.flatMap((service) => service.getSettings),
              Effect.map(
                ({ projectAfterWork, chiefNotes }) =>
                  pullRequestBaseWords(projectAfterWork[input.projectId]) +
                  (caller === undefined
                    ? ""
                    : projectNotes(chiefNotes[caller.id], input.projectId)),
              ),
              Effect.orElseSucceed(() => ""),
            )
          : "";
      const threads = yield* ThreadManagementService.ThreadManagementService;
      const backlog =
        route.chiefId === undefined
          ? yield* threads.getShellSnapshot().pipe(
              Effect.zipWith(Clock.currentTimeMillis, (shell, now) =>
                mergeBacklogWords(
                  shell.threads.map((thread) => ({ ...thread, working: false })),
                  input.projectId,
                  now,
                ),
              ),
              Effect.orElseSucceed(() => ""),
            )
          : "";
      return yield* orchestrator.sendToThread(scope, {
        threadId: target.threadId,
        message: `${route.message}${standing}${backlog}`,
        // A turn of its own, so it does not land in the middle of the other chief's work.
        ...(route.chiefId === undefined ? {} : { mode: "queue" as const }),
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
  t3_card: McpToolAccess.actsAsCaller((input, runId) =>
    Effect.gen(function* () {
      const { caller } = yield* readCaller();
      if (caller?.staffRole !== "chief" || runId === null)
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message:
            "Only the Chief of Staff thread puts cards in front of the user. Report to it, or ask with your question tool.",
        });
      const cards = yield* ChiefCards.ChiefCards;
      const threadId = caller.id;
      yield* (
        input.state === "settled"
          ? cards.settle({ threadId, runId, task: input.task })
          : cards.put({
              threadId,
              runId,
              task: input.task,
              title: input.title,
              line: input.line,
              needs:
                input.state === "needs_answer"
                  ? "answer"
                  : input.state === "needs_action"
                    ? "action"
                    : null,
              projectId: input.projectId ?? null,
              replies: input.replies ?? [],
              pullRequest: input.pullRequest ?? null,
            })
      ).pipe(Effect.mapError(unavailable));
      const { cards: open } = yield* cards.list.pipe(Effect.mapError(unavailable));
      return {
        open: open
          .filter((card) => card.threadId === threadId)
          .map(({ task, title, needs }) => ({
            task,
            state: needs === null ? "news" : `needs_${needs}`,
            title,
          })),
      };
    }),
  ),
  t3_merge_list: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller, threads } = yield* readCaller();
      if (caller?.staffRole !== "chief" && caller?.staffRole !== "lead")
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message:
            "Only the Chief of Staff and the leads keep the merge list. Report to your lead.",
        });
      const cards = yield* ChiefCards.ChiefCards;
      yield* cards
        .noteMerges(
          input.pullRequests.map(({ after = [], waitsFor = null, afterMerge = null, ...note }) => ({
            ...note,
            after,
            waitsFor,
            afterMerge,
          })),
        )
        .pipe(Effect.mapError(unavailable));
      const shell = yield* threads.getShellSnapshot().pipe(Effect.mapError(unavailable));
      const linked = new Set(
        shell.threads.flatMap(({ pullRequests }) =>
          (pullRequests ?? []).map(({ url }) => pullRequestPage(url)),
        ),
      );
      return {
        notListed: input.pullRequests
          .map(({ url }) => url)
          .filter((url) => !linked.has(pullRequestPage(url))),
      };
    }),
  ),
  t3_note: McpToolAccess.actsAsCaller((input, runId) =>
    Effect.gen(function* () {
      const { caller, threads } = yield* readCaller();
      const refuse = (message: string) =>
        new OrchestratorMcpFailure({ code: "capability_denied", message });
      if (caller?.staffRole !== "chief" || runId === null)
        return yield* refuse("Only a Chief of Staff has a notebook.");
      // A report or another person's words could otherwise plant a rule that stays for good.
      const { messages } = yield* threads
        .getThreadRecords(caller.id, ["messages"], { messageRunIds: [runId] })
        .pipe(Effect.mapError(unavailable));
      if (!messages.some(({ role, createdBy }) => role === "user" && createdBy === "user"))
        return yield* refuse(
          "The user wrote nothing in this turn, and only their own words go into the notebook. Ask them if it should.",
        );
      const secret = secretIn(input.note ?? "");
      if (secret !== null)
        return yield* refuse(`This holds ${secret}, which does not belong in the notebook.`);
      const settings = yield* ServerSettings.ServerSettingsService;
      return yield* writing.withPermits(1)(
        Effect.gen(function* () {
          const { chiefNotes } = yield* settings.getSettings.pipe(Effect.mapError(unavailable));
          const notes = chiefNotes[caller.id] ?? [];
          const next = writeNote(notes, { ...input, runId, now: yield* Clock.currentTimeMillis });
          if ("refused" in next)
            return yield* new OrchestratorMcpFailure({
              code: "invalid_request",
              message: next.refused,
            });
          if (next !== notes)
            yield* settings
              .updateSettings({ chiefNotes: { [caller.id]: next } })
              .pipe(Effect.mapError(unavailable));
          return { notebook: notebookText(next) };
        }),
      );
    }),
  ),
  t3_jobs: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const { caller, threads, scope } = yield* readCaller();
      if (caller?.staffRole !== "chief" && caller?.staffRole !== "lead")
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Only the Chief of Staff and the leads manage the line. Report to your lead.",
        });
      const machine = yield* MachineJobs.MachineJobs;
      if (input.job !== undefined)
        yield* machine
          .act(input.job)
          .pipe(
            Effect.mapError(
              ({ message }) => new OrchestratorMcpFailure({ code: "invalid_request", message }),
            ),
          );
      if (input.hold !== undefined)
        yield* machine.hold(input.hold).pipe(Effect.mapError(unavailable));
      const { held, waitsFor, jobs } = yield* machine.list;
      const shell = yield* threads.getShellSnapshot().pipe(Effect.mapError(unavailable));
      const titles = new Map(shell.threads.map(({ id, title }) => [id, title]));
      return {
        held,
        waitsFor,
        jobs: jobs.map(({ id, title, threadId, askedAt, startedAt }) => ({
          id,
          title,
          state: startedAt === null ? ("waiting" as const) : ("running" as const),
          since: startedAt ?? askedAt,
          thread:
            threadId === null
              ? null
              : McpInvocationContext.threadLinkFor(scope, threadId, titles.get(threadId) ?? title),
        })),
      };
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof StaffToolkit.tools>;

export const layer = McpToolAccess.toLayer(StaffToolkit, handlers);
