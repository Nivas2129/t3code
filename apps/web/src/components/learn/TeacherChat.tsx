import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import { learnerWords, learnQuestion } from "@t3tools/shared/learnMessages";
import { T, useGT, useMessages } from "gt-react";
import { ArrowUpIcon } from "lucide-react";
import { useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { CrewFace } from "~/components/overview/CrewSprite";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import type { MessageResolver } from "~/i18n/messages";
import { deriveTimelineEntriesFromVisibleTurnItems } from "~/session-logic";
import { useThreadProjection } from "~/state/entities";

import { TEACHER } from "./useLearn";

interface Said {
  readonly id: string;
  readonly mine: boolean;
  readonly text: string;
  readonly streaming: boolean;
}

/** What learner and teacher said to each other. The board's own reports and notes made on the way are not part of that. */
function conversation(
  thread: Pick<OrchestrationV2ThreadProjection, "visibleTurnItems">,
  m: MessageResolver,
): ReadonlyArray<Said> {
  const said: Array<Said> = [];
  /** Whether what was said last may still turn out to be a note made on the way to the answer. */
  let underWay = false;
  for (const entry of deriveTimelineEntriesFromVisibleTurnItems({
    visibleTurnItems: thread.visibleTurnItems,
    optimisticMessages: [],
    resolve: m,
  })) {
    if (entry.kind === "work" && underWay) {
      said.pop();
      underWay = false;
    }
    if (entry.kind !== "message") continue;
    const { id, role, streaming } = entry.message;
    const mine = role === "user";
    const text = mine ? learnerWords(entry.message.text) : entry.message.text.trim();
    if (mine) underWay = false;
    if (text === null || text === "") continue;
    said.push({ id, mine, text, streaming });
    underWay = !mine;
  }
  return said;
}

/** For the learner's own questions, beside the board. */
export function TeacherChat(props: {
  readonly threadRef: ScopedThreadRef;
  /** What the learner has in front of them, for the teacher to know what "this" is. */
  readonly at: { readonly title: string; readonly code: string | undefined } | undefined;
  readonly working: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const thread = useThreadProjection(props.threadRef);
  const send = useSendThreadMessage();
  const [draft, setDraft] = useState("");
  const [asked, setAsked] = useState(false);
  const said = thread === null ? [] : conversation(thread.projection, m);
  const waits = asked && props.working && said.at(-1)?.mine !== false;
  const ask = async () => {
    const words = draft.trim();
    if (words === "") return;
    setDraft("");
    setAsked(true);
    if (!(await send(props.threadRef, learnQuestion(words, props.at)))) setDraft(words);
  };
  return (
    <section aria-label={gt`Your teacher`} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-4 py-4">
        <ol className="mb-auto flex flex-col gap-4">
          {said.map(({ id, mine, text, streaming }) => (
            <li
              key={id}
              className={
                mine
                  ? "max-w-[88%] self-end rounded-2xl rounded-tr-md bg-message px-3.5 py-2 text-sm whitespace-pre-wrap text-message-foreground wrap-anywhere motion-safe:animate-step-in"
                  : "flex gap-2.5 motion-safe:animate-step-in"
              }
              dir={mine ? "auto" : undefined}
            >
              {mine ? (
                text
              ) : (
                <>
                  {TEACHER ? <CrewFace member={TEACHER} lit className="m-0 size-6" /> : null}
                  <ChatMarkdown
                    math
                    text={text}
                    cwd={undefined}
                    threadRef={props.threadRef}
                    environmentId={props.threadRef.environmentId}
                    isStreaming={streaming}
                    streamingId={id}
                    className="min-w-0 flex-1 text-sm"
                  />
                </>
              )}
            </li>
          ))}
          {waits ? (
            <li role="status" className="text-sm text-muted-foreground">
              <T>Thinking about it</T>
            </li>
          ) : null}
        </ol>
      </div>
      <form
        className="relative p-3 pt-0 [&_textarea]:resize-none"
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
      >
        <Textarea
          rows={2}
          value={draft}
          aria-label={gt`Ask your teacher`}
          placeholder={gt`Ask about anything you don't get`}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void ask();
          }}
        />
        {draft.trim() === "" ? null : (
          <div className="absolute end-5 bottom-5">
            <Button type="submit" size="icon-xs" aria-label={gt`Send`}>
              <ArrowUpIcon />
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}
