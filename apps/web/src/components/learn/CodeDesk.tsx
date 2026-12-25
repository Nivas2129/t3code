import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { LearnAsk, LearnRun, LearnStep } from "@t3tools/contracts/learn";
import { T, useGT } from "gt-react";
import { CheckIcon, PlayIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { formatShortcutLabel } from "~/keybindings";
import { cn } from "~/lib/utils";

import { CodeField } from "./CodeField";
import { useLearnActions } from "./useLearn";

const fenced = (language: string, code: string) => `\`\`\`\`${language}\n${code}\n\`\`\`\``;

/** Where the learner writes code that really runs. */
export function CodeDesk(props: {
  readonly threadId: ThreadId;
  readonly step: LearnStep;
  readonly ask: Extract<LearnAsk, { readonly kind: "code" }>;
  readonly code: string;
  readonly onCode: (code: string) => void;
  readonly hintsUsed: number;
  /** Called before a run that may finish the step, so that it stays in view. */
  readonly onRun: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const { ask, step } = props;
  const { runCode } = useLearnActions();
  const [running, setRunning] = useState(false);
  const [ran, setRan] = useState<LearnRun | null>(null);
  const [fresh, setFresh] = useState(0);
  const done = step.result !== null;

  const run = async () => {
    if (running || done) return;
    props.onRun();
    setRunning(true);
    const result = await runCode({
      threadId: props.threadId,
      stepId: step.id,
      code: props.code,
      hintsUsed: props.hintsUsed,
    });
    setRunning(false);
    if (result !== null) setRan(result.value);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    event.stopPropagation();
    void run();
  };

  return (
    <div onKeyDownCapture={onKeyDown}>
      <div className={cn(!done && "overflow-hidden rounded-xl border border-border bg-code")}>
        {done ? (
          <div>
            <ChatMarkdown
              text={fenced(ask.language, (step.result.answer || props.code).trimEnd())}
              cwd={undefined}
            />
          </div>
        ) : (
          <CodeField
            key={fresh}
            id={`${step.id}:${fresh}`}
            language={ask.language}
            code={props.code}
            onChange={props.onCode}
          />
        )}
        {ran === null || done ? null : <Checks ran={ran} />}
      </div>
      {done ? null : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button disabled={running} onClick={() => void run()}>
            {running ? <Spinner /> : <PlayIcon />}
            <T>Run</T>
            <span aria-hidden className="text-xs opacity-70">
              {formatShortcutLabel({
                key: "enter",
                modKey: true,
                metaKey: false,
                ctrlKey: false,
                shiftKey: false,
                altKey: false,
              })}
            </span>
          </Button>
          {props.children}
          {props.code === ask.starter ? null : (
            <Button
              size="icon"
              variant="ghost-muted"
              className="ms-auto"
              aria-label={gt`Start over`}
              title={gt`Start over`}
              onClick={() => {
                props.onCode(ask.starter);
                setRan(null);
                setFresh(fresh + 1);
              }}
            >
              <RotateCcwIcon />
            </Button>
          )}
        </div>
      )}
      <details className="mt-3 text-sm text-muted-foreground">
        <summary className="w-fit cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <T>What the checks look like</T>
        </summary>
        <div className="mt-2">
          <ChatMarkdown text={fenced(ask.language, ask.tests)} cwd={undefined} />
        </div>
      </details>
    </div>
  );
}

function Checks({ ran }: { readonly ran: LearnRun }) {
  return (
    <div role="status" className="border-t border-border bg-background px-4 py-3 text-sm">
      {ran.outcome === "broken" ? (
        <p className="font-medium">
          <T>It stopped before the checks were through</T>
        </p>
      ) : ran.outcome === "timeout" ? (
        <p className="font-medium">
          <T>Stopped after 10 seconds. Is there a loop that never ends?</T>
        </p>
      ) : null}
      {ran.checks.length === 0 ? null : (
        <ul className="flex flex-col gap-1.5">
          {ran.checks.map((check) => (
            <li key={check.name} className="flex items-start gap-2 motion-safe:animate-step-in">
              {check.ok ? (
                <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
              ) : (
                <XIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-error" />
              )}
              <span className="min-w-0 wrap-anywhere">
                <span className={cn(check.ok && "text-muted-foreground")}>{check.name}</span>
                {check.ok || check.detail === "" ? null : (
                  <span className="block font-mono text-xs/5 text-muted-foreground">
                    {check.detail}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {ran.output.trim() === "" ? null : (
        <pre className="mt-2 max-h-56 overflow-auto font-mono text-xs/5 whitespace-pre-wrap text-muted-foreground first:mt-0">
          {ran.output.trim()}
        </pre>
      )}
    </div>
  );
}
