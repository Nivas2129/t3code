import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  formatCompactRelativeElapsed,
  formatCompactRelativeTime,
} from "@t3tools/client-runtime/relative-time";
import type { CrewLine, CrewStation } from "@t3tools/client-runtime/state/crew-floor";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isStaffThread } from "@t3tools/client-runtime/state/staff-inbox";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { ArrowRightIcon, CheckIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { useMarkThreadVisited } from "~/hooks/useThreadActions";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { plainReply, useRunReply } from "~/hooks/useRunReply";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";

import { usePrimaryEnvironmentId } from "~/state/environments";

import { AfterWorkButton } from "./AfterWork";
import type { CrewMember } from "./crew";
import { CrewPicker } from "./CrewPicker";
import { type ReplyChip, ReplyChips } from "./ReplyChips";
import { useElsewhere } from "./useElsewhere";
import { useOpenQuestion } from "./useOpenQuestion";
import { useWorkingWords } from "./useWorkingWords";

const LINE_LIMIT = 3;
const DOT = { needs: "bg-warning", working: "bg-info", done: "bg-success" } satisfies Record<
  CrewLine["kind"],
  string
>;

/** The question a thread is stuck on, answered here when its choices fit in a row. */
function NeedsDetail(props: {
  readonly thread: EnvironmentThreadShell;
  readonly onCall: () => void;
  readonly onOpenInbox: () => void;
}) {
  const { thread } = props;
  const gt = useGT();
  const question = useOpenQuestion(thread);
  const inline = question.options.length > 0;
  const text = question.text ?? thread.runtime?.lastError ?? "";
  return (
    <>
      <p className="line-clamp-3 max-w-[72ch] text-sm wrap-anywhere" dir={textDirection(text)}>
        {text === "" ? <T>Waiting for your go-ahead</T> : text}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {inline ? (
          <ReplyChips
            replies={question.options}
            threadTitle={thread.title}
            onSend={(value) => void question.answer(value, "option")}
          />
        ) : null}
        {question.takesWords ? (
          <Button
            size={inline ? "sm-pill" : "sm"}
            variant={inline ? "ghost-muted" : "default"}
            aria-label={gt`Answer ${{ thread: thread.title }} in your own words`}
            onClick={props.onCall}
          >
            {inline ? (
              <T>Something else</T>
            ) : (
              <T context="verb, reply to an agent's question">Answer</T>
            )}
          </Button>
        ) : (
          <Button
            size={inline ? "sm-pill" : "sm"}
            variant={inline ? "ghost-muted" : "default"}
            aria-label={gt`Answer ${{ thread: thread.title }} in the Inbox`}
            onClick={props.onOpenInbox}
          >
            <T context="verb, reply to an agent's question">Answer</T>
            <ArrowRightIcon />
          </Button>
        )}
      </div>
    </>
  );
}

function DoneDetail({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const reply = useRunReply(thread);
  const text = reply === null ? "" : plainReply(reply);
  return text === "" ? null : (
    <span
      className="line-clamp-2 max-w-[72ch] motion-safe:animate-step-in"
      dir={textDirection(text)}
    >
      {text}
    </span>
  );
}

/** What a thread at work is on right now, without asking it. */
function WorkingDetail({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const m = useMessages();
  const now = Date.parse(useNowMinute());
  const { text, steps, done } = useWorkingWords(thread);
  const startedAt = thread.latestRun?.startedAt ?? null;
  const elapsed = startedAt === null ? 0 : Math.max(0, now - Date.parse(startedAt));
  // ponytail: assumes the steps left take as long as the ones done. Past run times of the project
  // would guess better once this proves too rough.
  const left = done >= 2 && done < steps.length ? (elapsed / done) * (steps.length - done) : 0;
  return (
    <>
      <span
        key={text}
        className="line-clamp-2 max-w-[72ch] motion-safe:animate-step-in"
        dir={textDirection(text)}
      >
        {text === "" ? <T>Working on it</T> : text}
      </span>
      {steps.length > 0 ? (
        <span className="mt-1.5 flex items-center gap-2 text-xs tabular-nums">
          <span aria-hidden className="flex w-28 gap-0.5">
            {steps.map((item) => (
              <span
                key={item.id}
                className={cn(
                  "h-1 min-w-px flex-1 rounded-full transition-colors duration-300",
                  item.status === "completed"
                    ? "bg-success"
                    : item.status === "running"
                      ? "bg-info"
                      : "bg-foreground/12",
                )}
              />
            ))}
          </span>
          <span>
            <T>
              <Var>{done}</Var> of <Var>{steps.length}</Var> steps
            </T>
          </span>
          {left >= 60_000 ? (
            <span>
              <T>
                about <Var>{formatCompactRelativeElapsed(left, m)}</Var> left
              </T>
            </span>
          ) : null}
        </span>
      ) : null}
    </>
  );
}

function Line(props: {
  readonly line: CrewLine;
  readonly replies: ReadonlyArray<ReplyChip>;
  readonly onCall: (thread: EnvironmentThreadShell) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const markVisited = useMarkThreadVisited();
  const send = useSendThreadMessage();
  useNowMinute();
  const { kind, thread, at } = props.line;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const seen = () => markVisited(threadRef, new Date().toISOString());
  return (
    <li className="group/line min-w-0">
      <div className="relative flex min-w-0 items-center gap-2">
        <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", DOT[kind])} />
        <button
          type="button"
          onClick={() =>
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(threadRef),
            })
          }
          className="min-w-0 cursor-pointer truncate rounded-sm text-start text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          dir={textDirection(thread.title)}
        >
          {isStaffThread(thread) ? <T>Lead</T> : thread.title}
        </button>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {formatCompactRelativeTime(at, m)}
        </span>
        {/* A mouse gets one-tap replies on the row it points at; a tap on the result offers them too. */}
        {kind === "done" && props.replies.length > 0 ? (
          <div className="absolute -inset-y-1 end-7 hidden items-center bg-linear-to-l from-background from-90% to-transparent ps-14 opacity-0 transition-opacity duration-150 group-hover/line:opacity-100 focus-within:opacity-100 has-[.undo-countdown]:opacity-100 lg:not-pointer-coarse:flex">
            <ReplyChips
              compact="row"
              replies={props.replies}
              threadTitle={thread.title}
              onSend={(reply) => {
                seen();
                void send(threadRef, reply);
              }}
            />
          </div>
        ) : null}
        {kind === "done" ? (
          <span className="ms-auto shrink-0">
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Mark ${{ thread: thread.title }} as seen`}
              title={gt`Mark as seen`}
              onClick={seen}
            >
              <CheckIcon />
            </Button>
          </span>
        ) : null}
      </div>
      <div className="mt-0.5 ps-3.5">
        {kind === "needs" ? (
          <NeedsDetail
            thread={thread}
            onCall={() => props.onCall(thread)}
            onOpenInbox={() => void navigate({ to: "/inbox", search: { thread: thread.id } })}
          />
        ) : null}
        {kind === "needs" ? null : (
          <button
            type="button"
            onClick={() => props.onCall(thread)}
            className="block w-full cursor-pointer rounded-sm text-start text-sm text-muted-foreground transition-colors duration-150 wrap-anywhere outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {kind === "working" ? (
              <WorkingDetail thread={thread} />
            ) : (
              <DoneDetail thread={thread} />
            )}
          </button>
        )}
      </div>
    </li>
  );
}

/** A project with something going on: its lead stands on the line, its threads beside. */
export function StationRow(props: {
  readonly station: CrewStation;
  readonly member: CrewMember | undefined;
  readonly replies: ReadonlyArray<ReplyChip>;
  readonly onPick: (id: string) => void;
  readonly onOpenLead: () => void;
  /** The character is at the bar. */
  readonly away: boolean;
  /** Has the character come to the bar to report on one of its threads. */
  readonly onCall: (thread: EnvironmentThreadShell) => void;
}) {
  const { station, member } = props;
  const [expanded, setExpanded] = useState(false);
  // The rule is a setting of the machine the project is on.
  const local = usePrimaryEnvironmentId() === station.project.environmentId;
  const elsewhere = useElsewhere(station.project.environmentId);
  // What is open speaks for the project; with nothing open, its newest result does.
  const open = station.lines.filter((line) => line.kind !== "done").slice(0, LINE_LIMIT);
  const lines = expanded ? station.lines : open.length > 0 ? open : station.lines.slice(0, 1);
  const hidden = station.lines.length - lines.length;
  const firstDone = lines.find((line) => line.kind === "done");
  return (
    <li
      data-crew-row={`${station.project.environmentId}:${station.project.id}`}
      className="flex min-w-0 items-end gap-4 border-b border-border sm:gap-6"
    >
      {member === undefined ? null : (
        <CrewPicker
          member={member}
          pose={station.state}
          projectTitle={station.project.title}
          hopId={`${station.project.environmentId}:${station.project.id}`}
          away={props.away}
          spriteClassName="size-20 sm:size-28"
          onPick={props.onPick}
        />
      )}
      <div className="min-w-0 flex-1 pt-5 pb-4">
        <div className="mb-2 flex min-w-0 items-center gap-2">
          <h3 className="min-w-0 truncate text-base font-semibold">
            <button
              type="button"
              onClick={props.onOpenLead}
              className="cursor-pointer rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {station.project.title}
            </button>
          </h3>
          {local ? (
            <AfterWorkButton
              projectId={station.project.id}
              projectTitle={station.project.title}
              member={member}
            />
          ) : elsewhere === null ? null : (
            <span className="min-w-0 truncate text-xs text-muted-foreground">{elsewhere}</span>
          )}
        </div>
        <ul className="flex flex-col gap-4">
          {lines.map((line) => (
            <Line
              key={line.thread.id}
              line={line}
              // One set per project: its lead, or its newest result, takes the follow-up.
              replies={line === firstDone ? props.replies : []}
              onCall={props.onCall}
            />
          ))}
        </ul>
        {hidden > 0 ? (
          <div className="ms-1.5 mt-1.5">
            <Button size="xs" variant="ghost-muted" onClick={() => setExpanded(true)}>
              <T>
                Show <Var>{hidden}</Var> more
              </T>
            </Button>
          </div>
        ) : null}
      </div>
    </li>
  );
}
