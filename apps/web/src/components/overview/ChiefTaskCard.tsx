import type { ChiefCard } from "@t3tools/contracts/chiefCard";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { plainReply } from "~/hooks/useRunReply";
import { openAssistantCitation } from "~/lib/assistantCitationNavigation";
import { useProject } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQueryData } from "~/state/query";
import { textDirection } from "~/textDirection";

import type { CrewMember } from "./crew";
import { ReplyChips } from "./ReplyChips";
import { ReplyField, TaskCard, TaskCardArrow, taskCardTitle } from "./TaskCard";
import { useClearChiefCard } from "./useChiefCards";

const OPENING_LENGTH = 40;

/** Leads to the chief's own words about the card, in the chat below. */
function useCardSource(threadRef: ScopedThreadRef, card: ChiefCard) {
  const navigate = useNavigate();
  const { messageId } = card;
  const reply = useEnvironmentQueryData(
    messageId === null
      ? null
      : projectEnvironment.runReply({
          environmentId: threadRef.environmentId,
          input: { runId: card.runId },
        }),
  );
  const text = (reply?.text ?? "")
    .split("\n")
    .map((line) => plainReply(line))
    .find((line) => line !== "")
    ?.slice(0, OPENING_LENGTH);
  if (messageId === null || text === undefined) return undefined;
  return () =>
    openAssistantCitation(
      navigate,
      {
        version: 1,
        ...threadRef,
        messageId,
        text,
        start: 0,
        end: text.length,
        prefix: "",
        suffix: "",
      },
      null,
    );
}

/** What the chief put in front of the user about one task. */
export function ChiefTaskCard(props: {
  readonly threadRef: ScopedThreadRef;
  readonly card: ChiefCard;
  readonly member: CrewMember | undefined;
  readonly onAnswered: (words: string) => void;
}) {
  const gt = useGT();
  const { threadRef, card } = props;
  const project = useProject(
    card.projectId === null
      ? null
      : { environmentId: threadRef.environmentId, projectId: card.projectId },
  );
  const openSource = useCardSource(threadRef, card);
  const send = useSendThreadMessage();
  const clear = useClearChiefCard();
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const done = async () => {
    if (busy) return;
    setBusy(true);
    // The chief may have been waiting for this to go on.
    if (card.needs !== "action" || (await send(threadRef, `About "${card.title}": done.`)))
      await clear(threadRef.environmentId, card);
    setBusy(false);
  };
  const answer = async (words: string) => {
    // The chat may have moved on, so the words name what they are about.
    if (!(await send(threadRef, `About "${card.title}": ${words}`))) return false;
    props.onAnswered(words);
    await clear(threadRef.environmentId, card);
    return true;
  };
  const replies = card.needs === "answer" ? card.replies : [];
  // The project stands right below, and models name it anyway.
  const name = `${project?.title}: `;
  const title = card.title.startsWith(name)
    ? card.title.charAt(name.length).toUpperCase() + card.title.slice(name.length + 1)
    : card.title;
  const replyButton = (
    <Button
      size="sm-pill"
      variant={card.needs === "answer" && replies.length === 0 ? "default" : "outline"}
      onClick={() => setWriting(true)}
    >
      {card.needs === "answer" ? (
        <T context="verb, reply to an agent's question">Answer</T>
      ) : (
        <T context="verb, answer a message">Reply</T>
      )}
    </Button>
  );
  return (
    <TaskCard
      label={card.title}
      member={props.member}
      needsUser={card.needs !== null}
      since={card.createdAt}
      title={
        openSource === undefined ? (
          <span className={taskCardTitle}>{title}</span>
        ) : (
          <button type="button" className={taskCardTitle} onClick={openSource}>
            {title}
            <TaskCardArrow />
          </button>
        )
      }
      from={project?.title}
      actions={
        writing ? (
          <ReplyField
            autoFocus
            placeholder={gt`Answer in your own words`}
            onSend={answer}
            onCancel={() => setWriting(false)}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {replies.length === 0 ? null : (
              <ReplyChips
                replies={replies.map((text) => ({ text }))}
                threadTitle={card.title}
                onSend={(words) => void answer(words)}
              />
            )}
            {card.needs === "answer" ? replyButton : null}
            <Button
              size="sm-pill"
              variant={card.needs === "answer" ? "ghost-muted" : "default"}
              // Not `disabled`, which would drop the keyboard's place in the stack.
              aria-disabled={busy}
              onClick={() => void done()}
            >
              {card.needs === "answer" ? null : <CheckIcon />}
              {card.needs === "answer" ? (
                <T context="button, take a question away without an answer">Dismiss</T>
              ) : card.needs === null ? (
                <T context="button, the user has seen a result">Got it</T>
              ) : (
                <T context="button, the user has done what a task needed">Done</T>
              )}
            </Button>
            {card.needs === "answer" ? null : replyButton}
          </div>
        )
      }
    >
      {card.line === "" ? null : (
        <p
          className="max-w-[64ch] text-pretty wrap-anywhere text-muted-foreground"
          dir={textDirection(card.line)}
        >
          {card.line}
        </p>
      )}
    </TaskCard>
  );
}
