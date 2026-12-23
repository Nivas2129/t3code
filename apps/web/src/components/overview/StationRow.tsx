import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  formatCompactRelativeElapsed,
  formatCompactRelativeTime,
} from "@t3tools/client-runtime/relative-time";
import type { CrewLine, CrewStation } from "@t3tools/client-runtime/state/crew-floor";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isStaffThread } from "@t3tools/client-runtime/state/staff-inbox";
import {
  buildPendingUserInputAnswers,
  togglePendingUserInputOptionSelection,
} from "@t3tools/client-runtime/state/pending-user-input";
import { derivePendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import { T, useGT, useMessages, Var } from "gt-react";
import { ArrowRightIcon, CheckIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { useMarkThreadVisited } from "~/hooks/useThreadActions";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { plainReply, useRunReply } from "~/hooks/useRunReply";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { findLatestTaskList } from "~/session-logic";
import { threadEnvironment, useEnvironmentThread } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";

import { RECOMMENDED } from "../inbox/inboxQuestion";
import type { CrewMember } from "./crew";
import { CrewPicker } from "./CrewPicker";
import { type ReplyChip, ReplyChips } from "./ReplyChips";

const LINE_LIMIT = 3;
const INLINE_OPTION_LIMIT = 4;
const DOT = { needs: "bg-warning", working: "bg-info", done: "bg-success" } satisfies Record<
  CrewLine["kind"],
  string
>;

/** The question a thread is stuck on, answered here when its choices fit in a row. */
function NeedsDetail(props: {
  readonly thread: EnvironmentThreadShell;
  readonly onOpenInbox: () => void;
}) {
  const { thread } = props;
  const gt = useGT();
  const detail = Option.getOrNull(useEnvironmentThread(thread.environmentId, thread.id).data);
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    label: "answer from overview",
  });
  const requests = detail === null ? null : derivePendingThreadRequests(detail);
  const input = requests?.approvals.length === 0 ? requests.userInputs[0] : undefined;
  const question = input?.questions[0];
  const inline =
    input !== undefined &&
    question !== undefined &&
    input.responseCapability !== "not_resumable" &&
    input.questions.length === 1 &&
    question.multiSelect !== true &&
    question.options.length > 0 &&
    question.options.length <= INLINE_OPTION_LIMIT;
  const text = question?.question ?? thread.runtime?.lastError ?? "";
  return (
    <>
      <p className="line-clamp-3 max-w-[72ch] text-sm wrap-anywhere" dir={textDirection(text)}>
        {text === "" ? <T>Waiting for your go-ahead</T> : text}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {inline ? (
          <ReplyChips
            replies={question.options.map((option) => ({
              text: option.value ?? option.label,
              label: option.label.replace(RECOMMENDED, ""),
              hint: option.description,
              recommended: RECOMMENDED.test(option.label),
            }))}
            threadTitle={thread.title}
            onSend={(value) => {
              const answers = buildPendingUserInputAnswers([question], {
                [question.id]: togglePendingUserInputOptionSelection(question, undefined, value),
              });
              if (answers === null) return;
              void respond({
                environmentId: thread.environmentId,
                input: { threadId: thread.id, requestId: input.requestId, answers },
              });
            }}
          />
        ) : null}
        <Button
          size={inline ? "sm-pill" : "sm"}
          variant={inline ? "ghost-muted" : "default"}
          aria-label={gt`Answer ${{ thread: thread.title }} in the Inbox`}
          onClick={props.onOpenInbox}
        >
          {inline ? (
            <T>Something else</T>
          ) : (
            <T context="verb, reply to an agent's question">Answer</T>
          )}
          <ArrowRightIcon />
        </Button>
      </div>
    </>
  );
}

function DoneDetail({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const text = useRunReply(thread);
  return text === null ? null : (
    <p
      className="line-clamp-2 max-w-[72ch] text-sm text-muted-foreground wrap-anywhere motion-safe:animate-step-in"
      dir={textDirection(text)}
    >
      {text}
    </p>
  );
}

/** What a thread at work is on right now, without asking it. */
function WorkingDetail({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const m = useMessages();
  const now = Date.parse(useNowMinute());
  const detail = Option.getOrNull(useEnvironmentThread(thread.environmentId, thread.id).data);
  const steps = findLatestTaskList(detail)?.steps ?? [];
  const done = steps.filter((step) => step.status === "completed").length;
  const step = steps.find((candidate) => candidate.status === "running")?.text;
  const startedAt = thread.latestRun?.startedAt ?? null;
  const elapsed = startedAt === null ? 0 : Math.max(0, now - Date.parse(startedAt));
  // ponytail: assumes the steps left take as long as the ones done. Past run times of the project
  // would guess better once this proves too rough.
  const left = done >= 2 && done < steps.length ? (elapsed / done) * (steps.length - done) : 0;
  const said = detail?.messages.findLast(
    (message) => message.role === "assistant" && message.text.trim() !== "",
  );
  // Agents say what they do next at the end of what they write.
  const text = step ?? plainReply(said?.text.trim().split(/\n+/).at(-1) ?? "");
  return (
    <>
      <p
        key={text}
        className="line-clamp-2 motion-safe:animate-step-in text-sm text-muted-foreground wrap-anywhere"
        dir={textDirection(text)}
      >
        {text === "" ? <T>Getting started</T> : text}
      </p>
      {steps.length > 0 ? (
        <div className="mt-1.5 flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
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
        </div>
      ) : null}
    </>
  );
}

function Line(props: { readonly line: CrewLine; readonly replies: ReadonlyArray<ReplyChip> }) {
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
    <li className="min-w-0">
      <div className="flex min-w-0 items-center gap-2">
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
        {kind === "working" ? <WorkingDetail thread={thread} /> : null}
        {kind === "needs" ? (
          <NeedsDetail
            thread={thread}
            onOpenInbox={() => void navigate({ to: "/inbox", search: { thread: thread.id } })}
          />
        ) : null}
        {kind === "done" ? <DoneDetail thread={thread} /> : null}
        {kind === "done" && props.replies.length > 0 ? (
          <div className="mt-2">
            <ReplyChips
              replies={props.replies}
              threadTitle={thread.title}
              onSend={(reply) => {
                seen();
                void send(threadRef, reply);
              }}
            />
          </div>
        ) : null}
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
}) {
  const { station, member } = props;
  const [expanded, setExpanded] = useState(false);
  // What is open speaks for the project; with nothing open, its newest result does.
  const open = station.lines.filter((line) => line.kind !== "done").slice(0, LINE_LIMIT);
  const lines = expanded ? station.lines : open.length > 0 ? open : station.lines.slice(0, 1);
  const hidden = station.lines.length - lines.length;
  const firstDone = lines.find((line) => line.kind === "done");
  return (
    <li className="flex min-w-0 items-end gap-4 border-b border-border sm:gap-6">
      {member === undefined ? null : (
        <CrewPicker
          member={member}
          pose={station.state}
          projectTitle={station.project.title}
          hopId={`${station.project.environmentId}:${station.project.id}`}
          spriteClassName="size-20 sm:size-28"
          onPick={props.onPick}
        />
      )}
      <div className="min-w-0 flex-1 pt-5 pb-4">
        <h3 className="mb-2 min-w-0 truncate text-base font-semibold">
          <button
            type="button"
            onClick={props.onOpenLead}
            className="cursor-pointer rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {station.project.title}
          </button>
        </h3>
        <ul className="flex flex-col gap-4">
          {lines.map((line) => (
            <Line
              key={line.thread.id}
              line={line}
              // One set per project: its lead, or its newest result, takes the follow-up.
              replies={line === firstDone ? props.replies : []}
            />
          ))}
        </ul>
        {hidden > 0 ? (
          <div className="mt-2">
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
