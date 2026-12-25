import { T, useGT, useMessages, Var } from "gt-react";
import { ArrowUpIcon, ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import { createContext, use, useState, type ReactNode, type Ref } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";

import type { CrewMember } from "./crew";
import { CrewSprite } from "./CrewSprite";

/** What the stack a card lies on lets the user do with any card. */
export const TaskCardStack = createContext<{
  readonly ref: Ref<HTMLElement>;
  readonly count: number;
  readonly onLater: () => void;
  readonly onFold: () => void;
} | null>(null);

export const taskCardTitle =
  "group/open rounded-sm text-start text-[0.9375rem] leading-snug font-semibold text-pretty wrap-anywhere outline-none [button&]:cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Follows a title that leads somewhere. */
export const TaskCardArrow = () => (
  <ChevronRightIcon
    aria-hidden
    className="ms-1 inline size-3.5 align-[-0.125em] text-muted-foreground transition-transform duration-150 group-hover/open:translate-x-0.5 rtl:rotate-180"
  />
);

/** One matter for the user, brought by whoever leads it. */
export function TaskCard(props: {
  readonly label: string;
  readonly member: CrewMember | undefined;
  readonly needsUser: boolean;
  readonly since: string;
  readonly title: ReactNode;
  /** Where it comes from. */
  readonly from?: ReactNode;
  readonly actions: ReactNode;
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const stack = use(TaskCardStack);
  const now = Date.parse(useNowMinute());
  return (
    <article
      ref={stack?.ref}
      tabIndex={-1}
      aria-label={props.label}
      className="task-card group/crew relative flex min-h-34 rounded-2xl border border-border bg-card text-card-foreground outline-none"
      style={{ "--crew": props.member?.color ?? "transparent" } as React.CSSProperties}
    >
      {props.member === undefined ? null : (
        <span className="pointer-events-none flex w-20 shrink-0 items-end ps-2 sm:w-26">
          <CrewSprite
            member={props.member}
            pose={props.needsUser ? "needs" : "done"}
            className="w-full"
          />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col p-3 ps-3">
        <header className="flex min-w-0 items-start gap-3">
          <div className="min-w-0 flex-1">{props.title}</div>
          {stack === null ? null : (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              className="-mt-0.5 -me-1"
              aria-label={gt`Fold away`}
              title={gt`Fold away`}
              onClick={stack.onFold}
            >
              <ChevronDownIcon />
            </Button>
          )}
        </header>
        <p className="flex min-w-0 gap-1.5 text-xs leading-5 text-muted-foreground">
          <span
            className={cn(
              "shrink-0 font-medium",
              props.needsUser ? "text-warning-foreground" : "text-success-foreground",
            )}
          >
            {props.needsUser ? <T>Needs you</T> : <T>New result</T>}
          </span>
          <span aria-hidden>·</span>
          {props.from === undefined ? null : (
            <>
              <span className="min-w-0 truncate" dir="auto">
                {props.from}
              </span>
              <span aria-hidden>·</span>
            </>
          )}
          <span className="shrink-0 tabular-nums">
            {formatCompactRelativeTime(props.since, m, now)}
          </span>
        </p>
        <div className="mt-1.5 max-h-64 overflow-y-auto text-sm empty:hidden [&_section]:border-0 [&_section]:p-0">
          {props.children}
        </div>
        <footer className="mt-auto flex items-end justify-end gap-2 pt-3 max-sm:flex-wrap">
          <div className="min-w-0 flex-1 max-sm:basis-full">{props.actions}</div>
          {stack === null || stack.count < 2 ? null : (
            <Button size="sm-pill" variant="ghost-muted" onClick={stack.onLater}>
              <T context="button, look at this card after the others">Later</T>
              <span className="tabular-nums opacity-80">
                <T>
                  <Var>{stack.count - 1}</Var> more
                </T>
              </span>
            </Button>
          )}
        </footer>
      </div>
    </article>
  );
}

/** An answer in the user's own words. `onSend` says whether it went out. */
export function ReplyField(props: {
  readonly placeholder: string;
  readonly autoFocus: boolean;
  /** What did not go out the last time. */
  readonly words?: string | undefined;
  readonly onSend: (words: string) => Promise<boolean>;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const [words, setWords] = useState(props.words ?? "");
  const [sending, setSending] = useState(false);
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={async (event) => {
        event.preventDefault();
        if (sending || words.trim() === "") return;
        setSending(true);
        const sent = await props.onSend(words.trim());
        setSending(false);
        if (sent) setWords("");
      }}
    >
      <Input
        size="sm"
        autoFocus={props.autoFocus}
        aria-label={gt`Your answer`}
        placeholder={props.placeholder}
        value={words}
        onChange={(event) => setWords(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          setWords("");
          props.onCancel();
        }}
      />
      <Button
        type="submit"
        size="icon-sm"
        aria-label={gt`Send answer`}
        disabled={sending || words.trim() === ""}
      >
        <ArrowUpIcon />
      </Button>
    </form>
  );
}
