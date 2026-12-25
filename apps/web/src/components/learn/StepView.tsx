import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { LearnAnswerInput, LearnResult, LearnStep } from "@t3tools/contracts/learn";
import { learnQuestion } from "@t3tools/shared/learnMessages";
import { msg, T, useGT, useMessages } from "gt-react";
import { LightbulbIcon } from "lucide-react";
import { useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { HtmlRenderFrame } from "~/components/chat/HtmlRenderFrame";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

import { CodeDesk } from "./CodeDesk";
import { useLearnActions } from "./useLearn";

const WISH = {
  harder: "This is too easy for me. Skip ahead to something harder.",
  theory: "Teach me the theory behind this first, then ask me again.",
  deeper: "Go deeper on this: how it works underneath, and what the sources found.",
};

const VERDICT = {
  right: { label: msg("That's right"), className: "text-success-foreground" },
  partly: { label: msg("Partly right"), className: "text-warning-foreground" },
  wrong: { label: msg("Not quite"), className: "text-error-foreground" },
  shown: { label: msg("Here is the answer"), className: "text-foreground" },
  waiting: { label: msg("Your teacher is reading it"), className: "text-muted-foreground" },
} satisfies Record<LearnResult["verdict"], { readonly label: unknown; readonly className: string }>;

/** One thing to do: read, then predict, explain or build. */
export function StepView(props: {
  readonly threadRef: ScopedThreadRef;
  readonly step: LearnStep;
  /** Of the idea it is about, if the map has one. */
  readonly idea: string | null;
  readonly code: string;
  readonly onCode: (code: string) => void;
  readonly teacherWorks: boolean;
  /** The learner is about to finish it, and wants to read how it went. */
  readonly onAnswer: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { step, threadRef } = props;
  const { threadId } = threadRef;
  const { ask, result } = step;
  const { answer } = useLearnActions();
  const send = useSendThreadMessage();
  /** What the teacher was asked to put here instead. */
  const [wished, setWished] = useState<"harder" | "theory" | "deeper" | null>(null);
  const wish = async (kind: NonNullable<typeof wished>) => {
    setWished(kind);
    await send(threadRef, learnQuestion(WISH[kind], { title: step.title, code: undefined }));
  };
  const [hintsUsed, setHintsUsed] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  /** Handed in here and now, rather than looked back at. */
  const [justNow, setJustNow] = useState(false);

  const hand = async (
    input: Pick<LearnAnswerInput, "answer"> & Partial<Pick<LearnAnswerInput, "sure" | "gaveUp">>,
  ) => {
    if (busy) return;
    props.onAnswer();
    setJustNow(true);
    setBusy(true);
    await answer({ threadId, stepId: step.id, sure: true, gaveUp: false, hintsUsed, ...input });
    setBusy(false);
  };
  const helps = (
    <>
      {hintsUsed < step.hints.length ? (
        <Button variant="ghost-muted" onClick={() => setHintsUsed(hintsUsed + 1)}>
          <LightbulbIcon />
          {hintsUsed === 0 ? <T>Hint</T> : <T>Another hint</T>}
        </Button>
      ) : null}
      {ask.kind !== "read" && (step.hints.length === 0 || hintsUsed > 0) ? (
        <Button
          variant="ghost-muted"
          disabled={busy}
          onClick={() => void hand({ answer: ask.kind === "code" ? props.code : "", gaveUp: true })}
        >
          {ask.kind === "explain" ? <T>I can't say</T> : <T>Show me</T>}
        </Button>
      ) : null}
      {ask.kind === "read" ? null : (
        <Button
          variant="ghost-muted"
          disabled={busy || props.teacherWorks}
          onClick={() => void wish("theory")}
        >
          <T>Explain it first</T>
        </Button>
      )}
      <Button
        variant="ghost-muted"
        disabled={busy || props.teacherWorks}
        onClick={() => void wish("harder")}
      >
        <T>Too easy</T>
      </Button>
      {wished !== null && props.teacherWorks ? (
        <span role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner />
          {wished === "harder" ? (
            <T>Finding something harder</T>
          ) : (
            <T>Your teacher is writing it</T>
          )}
        </span>
      ) : null}
    </>
  );

  return (
    <article className="motion-safe:animate-step-in">
      {props.idea === null ? null : (
        <p className="mb-2 text-sm text-muted-foreground" dir={textDirection(props.idea)}>
          {props.idea}
        </p>
      )}
      <h2
        className="text-2xl font-semibold tracking-tight text-balance"
        dir={textDirection(step.title)}
      >
        {step.title}
      </h2>
      <div className="mt-4">
        <ChatMarkdown
          math
          text={step.body}
          cwd={undefined}
          threadRef={threadRef}
          environmentId={threadRef.environmentId}
          className="text-base"
        />
      </div>
      {step.page === null ? null : (
        <div className="mt-5 overflow-hidden rounded-xl border border-border">
          <HtmlRenderFrame
            environmentId={threadRef.environmentId}
            htmlRender={step.page}
            threadRef={threadRef}
          />
        </div>
      )}
      {hintsUsed > 0 && result === null ? (
        <ol className="mt-6 flex flex-col gap-3">
          {step.hints.slice(0, hintsUsed).map((hint) => (
            <li key={hint} className="flex gap-3 text-sm motion-safe:animate-step-in">
              <LightbulbIcon aria-hidden className="mt-1 size-4 shrink-0 text-warning" />
              <ChatMarkdown math text={hint} cwd={undefined} className="min-w-0 text-sm" />
            </li>
          ))}
        </ol>
      ) : null}
      <div className="mt-7">
        {ask.kind === "choose" ? (
          <>
            <fieldset disabled={busy || result !== null} className="flex flex-col gap-2">
              <legend className="sr-only">
                <T>Your answer</T>
              </legend>
              {ask.options.map((option) => {
                const chosen = (result === null ? picked : result.answer) === option;
                const right =
                  result !== null &&
                  (result.solution ?? (result.verdict === "right" ? result.answer : null)) ===
                    option;
                return (
                  <label
                    key={option}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border px-4 py-3 transition-colors duration-150 has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-ring",
                      result === null && "cursor-pointer hover:bg-accent/60",
                      right
                        ? "border-success/60 bg-success/8"
                        : chosen
                          ? result === null
                            ? "border-foreground/50 bg-accent"
                            : "border-error/50 bg-error/6"
                          : "border-border",
                      result !== null && !right && !chosen && "opacity-55",
                    )}
                  >
                    <input
                      type="radio"
                      name={step.id}
                      checked={chosen}
                      onChange={() => setPicked(option)}
                      className="mt-1 size-4 shrink-0 accent-foreground"
                    />
                    <span className="min-w-0 flex-1">
                      <ChatMarkdown math text={option} cwd={undefined} className="text-sm" />
                    </span>
                  </label>
                );
              })}
            </fieldset>
            {result === null ? (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  disabled={picked === null || busy}
                  onClick={() => void hand({ answer: picked ?? "" })}
                >
                  <T context="answering a question while certain of it">I'm sure</T>
                </Button>
                <Button
                  variant="outline"
                  disabled={picked === null || busy}
                  onClick={() => void hand({ answer: picked ?? "", sure: false })}
                >
                  <T context="answering a question without being certain">It's a guess</T>
                </Button>
                {helps}
              </div>
            ) : null}
          </>
        ) : ask.kind === "explain" ? (
          result === null ? (
            <>
              <Textarea
                rows={4}
                size="lg"
                value={words}
                aria-label={gt`Your answer`}
                placeholder={gt`In your own words, as if to a friend`}
                onChange={(event) => setWords(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
                  event.preventDefault();
                  if (words.trim() !== "") void hand({ answer: words.trim() });
                }}
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  disabled={busy || words.trim() === ""}
                  onClick={() => void hand({ answer: words.trim() })}
                >
                  <T>Hand it in</T>
                </Button>
                {helps}
              </div>
            </>
          ) : result.answer === "" ? null : (
            <blockquote
              className="border-s-2 border-border ps-4 whitespace-pre-wrap text-muted-foreground wrap-anywhere"
              dir="auto"
            >
              {result.answer}
            </blockquote>
          )
        ) : ask.kind === "code" ? (
          <CodeDesk
            threadId={threadId}
            step={step}
            ask={ask}
            code={props.code}
            onCode={props.onCode}
            hintsUsed={hintsUsed}
            onRun={props.onAnswer}
          >
            {helps}
          </CodeDesk>
        ) : null}
      </div>
      {result === null || ask.kind === "read" ? null : (
        <div
          role="status"
          ref={
            justNow
              ? (element) => element?.scrollIntoView({ block: "nearest", behavior: "smooth" })
              : undefined
          }
          className="mt-6 scroll-mb-32 motion-safe:animate-step-in"
        >
          <p className={cn("font-medium", VERDICT[result.verdict].className)}>
            {ask.kind === "explain" && result.verdict === "shown" ? (
              <T>Fine. Your teacher finds another way in.</T>
            ) : (
              m(VERDICT[result.verdict].label)
            )}
          </p>
          {result.why === "" ? null : (
            <div className="mt-1">
              <ChatMarkdown math text={result.why} cwd={undefined} className="text-base" />
            </div>
          )}
          {ask.kind === "code" && result.solution !== null ? (
            <details open={result.verdict === "shown"} className="mt-3 text-sm">
              <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <T>How your teacher wrote it</T>
              </summary>
              <div className="mt-2">
                <ChatMarkdown
                  text={`\`\`\`\`${ask.language}\n${result.solution}\n\`\`\`\``}
                  cwd={undefined}
                />
              </div>
            </details>
          ) : null}
        </div>
      )}
      {ask.kind === "read" && result === null ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="lg" disabled={busy} onClick={() => void hand({ answer: "" })}>
            <T>Go on</T>
          </Button>
          <Button
            size="lg"
            variant="ghost-muted"
            disabled={busy || props.teacherWorks}
            onClick={() => void wish("deeper")}
          >
            <T>Go deeper</T>
          </Button>
          {helps}
        </div>
      ) : null}
    </article>
  );
}
