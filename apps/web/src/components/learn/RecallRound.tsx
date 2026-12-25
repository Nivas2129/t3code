import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { LearnGrade, LearnRecall, LearnSubject } from "@t3tools/contracts/learn";
import { remember } from "@t3tools/shared/learnMemory";
import { useNavigate } from "@tanstack/react-router";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { XIcon } from "lucide-react";
import { type KeyboardEvent, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { Textarea } from "~/components/ui/textarea";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { Constellation, useInDays } from "./Constellation";
import { useLearnActions } from "./useLearn";

const GRADES = [
  { grade: "again", label: msg("Forgot") },
  { grade: "hard", label: msg("Hard") },
  { grade: "good", label: msg("Knew it") },
  { grade: "easy", label: msg("Easy") },
] as const satisfies ReadonlyArray<{ readonly grade: LearnGrade; readonly label: unknown }>;

/** Goes over what is fading, one question at a time, until its stars burn again. */
export function RecallRound(props: {
  /** Fixed when the round starts, so that nothing moves while someone thinks. */
  readonly round: ReadonlyArray<LearnRecall>;
  /** As they are now. */
  readonly subjects: ReadonlyArray<LearnSubject>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const inDays = useInDays();
  const now = Date.parse(useNowMinute());
  const navigate = useNavigate();
  const environmentId = usePrimaryEnvironmentId();
  const sendToThread = useSendThreadMessage();
  const { recall } = useLearnActions();
  const [at, setAt] = useState(0);
  const [attempt, setAttempt] = useState("");
  const [shown, setShown] = useState(false);
  const [graded, setGraded] = useState<LearnGrade | null>(null);
  const [busy, setBusy] = useState(false);
  const question = props.round[at];
  const subject = props.subjects.find(({ threadId }) => threadId === question?.threadId);
  const idea = subject?.ideas.find(({ id }) => id === question?.ideaId);

  if (question === undefined || subject === undefined || idea === undefined)
    return (
      <div className="m-auto flex flex-col items-center gap-5 px-5 text-center motion-safe:animate-step-in">
        <h2 className="text-3xl font-semibold tracking-tight">
          <T>That was all of them</T>
        </h2>
        <p className="max-w-sm text-sm text-balance text-muted-foreground">
          <T>Each comes back just before you would lose it, a little later every time.</T>
        </p>
        <Button size="lg" autoFocus onClick={props.onClose}>
          <T>Done</T>
        </Button>
      </div>
    );

  const next = () => {
    setAt(at + 1);
    setAttempt("");
    setShown(false);
    setGraded(null);
  };
  const grade = async (how: LearnGrade) => {
    if (busy || graded !== null) return;
    setBusy(true);
    const { threadId, ideaId, id: recallId } = question;
    const saved = await recall({ threadId, ideaId, recallId, grade: how });
    setBusy(false);
    if (saved === null) return;
    setGraded(how);
  };
  const goOverIt = async () => {
    if (environmentId === null || busy) return;
    setBusy(true);
    const sent = await sendToThread(
      scopeThreadRef(environmentId, question.threadId),
      `I had trouble recalling "${idea.title}". You asked: ${question.question}${
        attempt.trim() === "" ? "" : `\nI said: ${attempt.trim()}`
      }\nGo over it with me again, another way than before.`,
    );
    setBusy(false);
    if (sent) void navigate({ to: "/learn/$threadId", params: { threadId: question.threadId } });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const typing = event.target instanceof HTMLTextAreaElement;
    if (event.key === "Escape") return props.onClose();
    if (!shown) {
      if (event.key === "Enter" && (!typing || event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setShown(true);
      }
      return;
    }
    const picked = GRADES[Number(event.key) - 1];
    if (!typing && picked !== undefined) void grade(picked.grade);
  };

  return (
    <div
      className="mx-auto my-auto flex w-full max-w-2xl flex-col px-5 py-10"
      onKeyDown={onKeyDown}
    >
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span className="tabular-nums">
          <T>
            <Var>{at + 1}</Var> of <Var>{props.round.length}</Var>
          </T>
        </span>
        <span className="min-w-0 truncate" dir="auto">
          {subject.title}
        </span>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          className="ms-auto"
          aria-label={gt`Stop for now`}
          title={gt`Stop for now`}
          onClick={props.onClose}
        >
          <XIcon />
        </Button>
      </div>
      <Constellation ideas={subject.ideas} here={idea.id} className="mx-6 mt-6 mb-8 h-24" />
      <div key={question.id} className="motion-safe:animate-step-in">
        <div className="text-xl leading-relaxed font-medium">
          <ChatMarkdown math text={question.question} cwd={undefined} className="text-xl/8" />
        </div>
        {shown ? (
          <div className="mt-6 flex flex-col gap-6 motion-safe:animate-step-in">
            {attempt.trim() === "" ? null : (
              <p
                className="border-s-2 border-border ps-3 text-sm whitespace-pre-wrap text-muted-foreground"
                dir="auto"
              >
                {attempt}
              </p>
            )}
            <ChatMarkdown math text={question.answer} cwd={undefined} className="text-base" />
            {graded === null ? (
              <fieldset disabled={busy}>
                <legend className="mb-2 text-sm text-muted-foreground">
                  <T>How well did you have it?</T>
                </legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {GRADES.map(({ grade: how, label }, index) => (
                    <button
                      key={how}
                      type="button"
                      autoFocus={how === "good"}
                      onClick={() => void grade(how)}
                      className="flex cursor-pointer flex-col items-start gap-0.5 rounded-lg border border-border px-3 py-2.5 text-start outline-none transition-colors duration-150 hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <span className="flex w-full items-center justify-between text-sm font-medium">
                        {m(label)}
                        <Kbd>{index + 1}</Kbd>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {inDays(remember(idea.memory, how, now).dueAt, now)}
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <Button size="lg" autoFocus onClick={next}>
                  {at + 1 < props.round.length ? <T>Next</T> : <T>Finish</T>}
                </Button>
                {graded === "again" || graded === "hard" ? (
                  <Button size="lg" variant="ghost" disabled={busy} onClick={() => void goOverIt()}>
                    <T>Go over it with the teacher</T>
                  </Button>
                ) : null}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-6 flex flex-col items-start gap-3">
            <Textarea
              autoFocus
              rows={3}
              value={attempt}
              aria-label={gt`Your answer`}
              placeholder={gt`Say it to yourself, or write it down`}
              onChange={(event) => setAttempt(event.target.value)}
            />
            <Button size="lg" onClick={() => setShown(true)}>
              <T>Show the answer</T>
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
