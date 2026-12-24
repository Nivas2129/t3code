import type { ChiefCard } from "@t3tools/contracts/chiefCard";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { plainReply } from "~/hooks/useRunReply";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { openAssistantCitation } from "~/lib/assistantCitationNavigation";
import { useProject } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQueryData } from "~/state/query";
import { textDirection } from "~/textDirection";

import type { CrewMember } from "./crew";
import { ReplyChips } from "./ReplyChips";
import { ReplyField, TaskCard, TaskCardArrow, taskCardTitle } from "./TaskCard";
import { MergeButton, PullRequestProgress, useCardPullRequest } from "./CardPullRequest";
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
  const pullRequest = useCardPullRequest(threadRef, card);
  const summary = pullRequest?.summary ?? null;
  const merged = summary?.state === "merged";
  const canMerge =
    summary?.state === "open" && summary.isDraft !== true && summary.mergeability !== "conflicting";
  // A merge is dealt with, however the card asked for it.
  const needs = merged ? null : card.needs;
  const openPullRequest = useOpenPrLink(threadRef);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const done = async () => {
    if (busy) return;
    setBusy(true);
    // The chief may have been waiting for this to go on.
    if (needs !== "action" || (await send(threadRef, `About "${card.title}": done.`)))
      await clear(threadRef.environmentId, card);
    setBusy(false);
  };
  const answer = async (words: string) => {
    // The chat may have moved on, so the words name what they are about.
    const about = merged ? `About "${card.title}", merged now` : `About "${card.title}"`;
    if (!(await send(threadRef, `${about}: ${words}`))) return false;
    props.onAnswered(words);
    // One that waits to go live stays, whatever the user says about it meanwhile.
    if (!merged) await clear(threadRef.environmentId, card);
    else setWriting(false);
    return true;
  };
  const replies =
    needs === "answer" ? card.replies.filter((text) => !canMerge || !/\bmerge\b/i.test(text)) : [];
  // The project stands right below, and models name it anyway.
  const name = `${project?.title}: `;
  // "Merge it" is no longer true once it is.
  const own = merged && card.needs !== null ? summary.title : card.title;
  const title = own.startsWith(name)
    ? own.charAt(name.length).toUpperCase() + own.slice(name.length + 1)
    : own;
  const replyButton = (
    <Button
      size="sm-pill"
      variant={needs === "answer" && replies.length === 0 && !canMerge ? "default" : "outline"}
      onClick={() => setWriting(true)}
    >
      {needs === "answer" ? (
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
      needsUser={needs !== null}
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
            {canMerge && pullRequest !== null ? (
              <MergeButton
                threadRef={threadRef}
                card={card}
                reference={pullRequest.reference}
                summary={summary}
                onMerged={() => void clear(threadRef.environmentId, card, true)}
              />
            ) : null}
            {replies.length === 0 ? null : (
              <ReplyChips
                replies={replies.map((text) => ({ text }))}
                threadTitle={card.title}
                onSend={(words) => void answer(words)}
              />
            )}
            {needs === "answer" ? replyButton : null}
            <Button
              size="sm-pill"
              variant={needs === "answer" || canMerge ? "ghost-muted" : "default"}
              // Not `disabled`, which would drop the keyboard's place in the stack.
              aria-disabled={busy}
              onClick={() => void done()}
            >
              {needs === "answer" || canMerge ? null : <CheckIcon />}
              {merged ? (
                <T context="button, a merged change has reached its users">It's live</T>
              ) : needs === "answer" || canMerge ? (
                <T context="button, take a question away without an answer">Dismiss</T>
              ) : needs === null ? (
                <T context="button, the user has seen a result">Got it</T>
              ) : (
                <T context="button, the user has done what a task needed">Done</T>
              )}
            </Button>
            {needs === "answer" ? null : replyButton}
            {pullRequest === null ? null : (
              <Button
                size="sm-pill"
                variant="ghost-muted"
                onClick={(event) => openPullRequest(event, pullRequest.url)}
              >
                <T>Open PR</T>
              </Button>
            )}
          </div>
        )
      }
    >
      {card.line === "" || (merged && card.needs !== null) ? null : (
        <p
          className="max-w-[64ch] text-pretty wrap-anywhere text-muted-foreground"
          dir={textDirection(card.line)}
        >
          {card.line}
        </p>
      )}
      {summary === null ? null : <PullRequestProgress summary={summary} />}
    </TaskCard>
  );
}
