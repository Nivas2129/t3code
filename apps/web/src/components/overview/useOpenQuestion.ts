import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  buildPendingUserInputAnswers,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
} from "@t3tools/client-runtime/state/pending-user-input";
import { derivePendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import * as Option from "effect/Option";

import { useChildThreadInputs } from "~/state/entities";
import { threadEnvironment, useEnvironmentThread } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";

import { RECOMMENDED } from "../inbox/inboxQuestion";
import type { ReplyChip } from "./ReplyChips";

const INLINE_OPTION_LIMIT = 4;

/**
 * What a thread waits for the user to decide, and how much of it a single line can answer. A
 * thread that is done itself can still wait on a question of a helper it started: `asker` is that
 * helper then, and the answer goes to it.
 */
export function useOpenQuestion(waiter: EnvironmentThreadShell | undefined) {
  const forHelper =
    waiter?.pendingSubagentRequest === "user_input" &&
    !waiter.hasPendingUserInput &&
    !waiter.hasPendingApprovals;
  const helper = useChildThreadInputs(
    forHelper ? scopeThreadRef(waiter.environmentId, waiter.id) : null,
  ).find((child) => child.hasPendingUserInput);
  const thread = helper ?? waiter;
  const detail = Option.getOrNull(
    useEnvironmentThread(thread?.environmentId ?? null, thread?.id ?? null).data,
  );
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    label: "answer from overview",
  });
  const requests = detail === null ? null : derivePendingThreadRequests(detail);
  const waiting = requests !== null && requests.approvals.length + requests.userInputs.length > 0;
  const input = requests?.approvals.length === 0 ? requests.userInputs[0] : undefined;
  const question = input?.questions[0];
  const simple =
    input !== undefined &&
    question !== undefined &&
    input.responseCapability !== "not_resumable" &&
    input.questions.length === 1 &&
    question.multiSelect !== true;
  const options: ReadonlyArray<ReplyChip> =
    simple && question.options.length <= INLINE_OPTION_LIMIT
      ? question.options.map((option) => ({
          text: option.value ?? option.label,
          label: option.label.replace(RECOMMENDED, ""),
          hint: option.description,
          recommended: RECOMMENDED.test(option.label),
        }))
      : [];
  const answer = async (value: string, how: "option" | "words"): Promise<boolean> => {
    if (thread === undefined || !simple) return false;
    const answers = buildPendingUserInputAnswers([question], {
      [question.id]:
        how === "option"
          ? togglePendingUserInputOptionSelection(question, undefined, value)
          : setPendingUserInputCustomAnswer(question, undefined, value),
    });
    if (answers === null) return false;
    const result = await respond({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, requestId: input.requestId, answers },
    });
    return result._tag === "Success";
  };
  return {
    /** The helper that asks in this thread's place. */
    helper,
    waiting,
    approval: requests?.approvals[0],
    text: question?.question ?? null,
    options,
    /** Whether an answer in the user's own words fits. */
    takesWords: simple && question.allowCustomAnswer !== false,
    answer,
  };
}
