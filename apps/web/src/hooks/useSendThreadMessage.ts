import type { StartThreadTurnInput } from "@t3tools/client-runtime/operations";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { newMessageId } from "~/lib/utils";
import { readThreadShell } from "~/state/entities";
import { startComposerTurn } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";

/** Goes on with a run that stopped, on another model or account; the text is left empty then. */
export type ThreadContinuation = Pick<
  StartThreadTurnInput,
  "manualContinuationOfRunId" | "modelSelection"
>;

/** Sends plain text to a listed thread without opening it. False after a failure it has reported. */
export function useSendThreadMessage() {
  const gt = useGT();
  const m = useMessages();
  const startTurn = useOrchestrationCommand(startComposerTurn, { reportFailure: false });
  return async (
    target: ScopedThreadRef,
    text: string,
    continuation?: ThreadContinuation,
  ): Promise<boolean> => {
    const thread = readThreadShell(target);
    if (thread === null) return false;
    const result = await startTurn({
      environmentId: target.environmentId,
      input: {
        threadId: target.threadId,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        ...(continuation === undefined ? {} : { ...continuation, dispatchMode: "start" }),
      },
    });
    if (result._tag === "Success") return true;
    if (!isAtomCommandInterrupted(result))
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not send your message`,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
        }),
      );
    return false;
  };
}
