import { endsInQuestion } from "@t3tools/client-runtime/state/staff-inbox";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { use } from "react";
import { create } from "zustand";

import {
  readThreadShell,
  readThreadTurnItems,
  useAssistantMessageText,
  useQuietThreadShellSelector,
} from "../../state/entities";
import { useChiefCards } from "../overview/useChiefCards";
import { answersThreadsOnly } from "./handOverNote";
import { replyLine, replyOpening } from "./replyOpening";
import { type TimelineRow, TimelineRowCtx } from "./timelineRowContext";

/** Replies the user opened or folded, until the app restarts: the timeline unmounts its rows. */
const useOpenedReplies = create<ReadonlyMap<string, boolean>>(() => new Map());

/**
 * Whether a chief's word on a report asks nothing of the user and is no news to them: neither a
 * question nor something with a card that is still open. The newest one stays in view.
 */
function useQuietReply(threadRef: ScopedThreadRef | null, runId: RunId | null, text: string) {
  const cards = useChiefCards();
  const last = useQuietThreadShellSelector(threadRef, (shell) =>
    shell?.source.staffRole === "chief" ? (shell.latestRun?.runId ?? null) : runId,
  );
  return (
    last !== runId &&
    !endsInQuestion(text.trim()) &&
    !cards.some((card) => card.threadId === threadRef?.threadId && card.runId === runId)
  );
}

/**
 * What to show of a chief's or lead's long word on a report. It came while the user was elsewhere
 * and a card already says the gist, so its opening will do until they want the rest.
 */
export function useReplyOpening(row: Extract<TimelineRow, { kind: "message" }>, text: string) {
  const ctx = use(TimelineRowCtx);
  const { id, runId, streaming } = row.message;
  const chosen = useOpenedReplies((opened) => opened.get(id));
  const { threadRef } = ctx;
  const quiet = useQuietReply(threadRef, runId ?? null, text);
  const report =
    streaming || threadRef === null || readThreadShell(threadRef)?.source.staffRole === undefined
      ? false
      : answersThreadsOnly(readThreadTurnItems(threadRef), runId);
  if (!report) return null;
  const opening = quiet ? replyLine(text) : replyOpening(text);
  if (opening === null || opening === "") return null;
  // What someone looks for may stand in the hidden part.
  const open = chosen ?? (ctx.findActive || ctx.citationRequest?.citation.messageId === id);
  return {
    open,
    quiet,
    text: open ? text : opening,
    toggle: () => useOpenedReplies.setState((opened) => new Map(opened).set(id, !open), true),
  };
}

/** Whether a run is down to the one line of its reply, so that how long it took is noise. */
export function useFoldedRun(runId: RunId): boolean {
  const { threadRef, findActive, citationRequest } = use(TimelineRowCtx);
  const items = threadRef === null ? [] : readThreadTurnItems(threadRef);
  const reply = items.findLast(
    ({ item }) => item.runId === runId && item.type === "assistant_message",
  )?.item;
  const said = reply?.type === "assistant_message" ? reply : null;
  const text = useAssistantMessageText(threadRef, said?.id) ?? "";
  const quiet = useQuietReply(threadRef, runId, text);
  const chosen = useOpenedReplies((opened) => opened.get(said?.messageId ?? ""));
  if (!quiet || said === null || replyLine(text) === "" || !answersThreadsOnly(items, runId))
    return false;
  return !(chosen ?? (findActive || citationRequest?.citation.messageId === said.messageId));
}
