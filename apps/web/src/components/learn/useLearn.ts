import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { LearnBoard, LearnState } from "@t3tools/contracts/learn";
import { dueRecalls } from "@t3tools/shared/learnMemory";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useChiefs } from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { resolveProjectDefaultProviderModelSelection } from "~/providerInstances";
import { useQuietThreadShells, useServerConfigs, waitForThreadShell } from "~/state/entities";
import { readEnvironmentProviders, usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQueryData } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import { crewById } from "../overview/crew";

/** Kakashi teaches here too. */
export const TEACHER = crewById("kakashi");

/** How a teacher or a reader is getting on. */
export type TeacherState = "working" | "stuck" | "idle";

export function teacherState(thread: EnvironmentThreadShell): TeacherState {
  switch (resolveThreadListRowStatus(thread)) {
    case "working":
    case "preparing":
    case "waiting":
      return "working";
    case "approval":
    case "input":
    case "action":
    case "request":
    case "failed":
    case "limited":
      return "stuck";
    default:
      return "idle";
  }
}

/** Everything being learned, without subjects that were put away. Null until it is known. */
export function useLearnState(): LearnState | null {
  const environmentId = usePrimaryEnvironmentId();
  const state = useEnvironmentQueryData(
    environmentId === null ? null : serverEnvironment.learnLive({ environmentId, input: {} }),
  );
  const threads = useQuietThreadShells();
  if (state === null) return null;
  const listed = new Set(
    threads.flatMap(({ id, archivedAt, source }) =>
      source.staffRole === "teacher" && archivedAt === null ? [id] : [],
    ),
  );
  return {
    ...state,
    subjects: state.subjects.filter(({ threadId }) => listed.has(threadId)),
    recalls: state.recalls.filter(({ threadId }) => listed.has(threadId)),
  };
}

/** What is about to be forgotten, in the order to ask it. */
export function useDueRecalls() {
  const now = Date.parse(useNowMinute());
  const state = useLearnState();
  return state === null ? [] : dueRecalls(state.subjects, state.recalls, now);
}

export function useLearnBoard(environmentId: EnvironmentId, threadId: ThreadId): LearnBoard | null {
  return useEnvironmentQueryData(
    serverEnvironment.learnBoardLive({ environmentId, input: { threadId } }),
  );
}

/** Each gives null after a failure it has reported. */
export function useLearnActions() {
  const gt = useGT();
  const m = useMessages();
  const environmentId = usePrimaryEnvironmentId();
  const quiet = { reportFailure: false };
  const start = useAtomCommand(serverEnvironment.learnStart, quiet);
  const answer = useAtomCommand(serverEnvironment.learnAnswer, quiet);
  const runCode = useAtomCommand(serverEnvironment.learnRun, quiet);
  const recall = useAtomCommand(serverEnvironment.learnRecall, quiet);
  const note = useAtomCommand(serverEnvironment.learnNote, quiet);
  const research = useAtomCommand(serverEnvironment.learnResearch, quiet);
  const run =
    <I, A, E>(
      command: (value: {
        readonly environmentId: EnvironmentId;
        readonly input: I;
      }) => Promise<AtomCommandResult<A, E>>,
      title: string,
    ) =>
    async (input: I): Promise<{ readonly value: A } | null> => {
      if (environmentId === null) return null;
      const result = await command({ environmentId, input });
      if (result._tag === "Success") return { value: result.value };
      if (!isAtomCommandInterrupted(result))
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title,
            description:
              thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
          }),
        );
      return null;
    };
  return {
    start: run(start, gt`Could not start the lesson`),
    answer: run(answer, gt`Could not hand in your answer`),
    runCode: run(runCode, gt`Could not run your code`),
    recall: run(recall, gt`Could not save how it went`),
    note: run(note, gt`Could not save this`),
    research: run(research, gt`Could not look for sources`),
  };
}

/** Finds a teacher and opens the lesson. False after a failure it has reported. */
export function useStartSubject() {
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const serverConfigs = useServerConfigs();
  const { active } = useChiefs();
  const { start } = useLearnActions();
  return async (ask: string, projectId: ProjectId | null): Promise<boolean> => {
    if (environmentId === null) return false;
    const config = serverConfigs.get(environmentId);
    const modelSelection = config
      ? resolveProjectDefaultProviderModelSelection(
          readEnvironmentProviders(environmentId) ?? [],
          config.settings,
          projectId,
        )
      : null;
    const started = await start({
      ask,
      ...(projectId === null ? {} : { projectId }),
      ...(active === undefined ? {} : { chiefId: active.id }),
      ...(modelSelection === null ? {} : { modelSelection }),
    });
    if (started === null) return false;
    const { threadId } = started.value;
    await waitForThreadShell(scopeThreadRef(environmentId, threadId));
    await navigate({ to: "/learn/$threadId", params: { threadId } });
    return true;
  };
}
