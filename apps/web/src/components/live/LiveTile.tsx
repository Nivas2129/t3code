import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { LiveTile as Tile } from "@t3tools/client-runtime/state/live-wall";
import { isStaffThread } from "@t3tools/client-runtime/state/staff-inbox";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import { part, plural, T, useGT } from "gt-react";
import { ArrowUpIcon, CheckIcon, ChevronRightIcon, SquareIcon } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { AgentElapsed } from "~/components/chat/AgentElapsed";
import { ChildApproval } from "~/components/chat/ChildThreadApprovals";
import { CrewSprite } from "~/components/overview/CrewSprite";
import { useElsewhere } from "~/components/overview/useElsewhere";
import { type ReplyChip, ReplyChips } from "~/components/overview/ReplyChips";
import { useOpenQuestion } from "~/components/overview/useOpenQuestion";
import { useThreadCrew } from "~/components/overview/useThreadCrew";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Kbd } from "~/components/ui/kbd";
import { toastManager } from "~/components/ui/toast";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { cn } from "~/lib/utils";
import { findLatestTaskList } from "~/session-logic";
import { useProject } from "~/state/entities";
import { threadEnvironment, useEnvironmentThread } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";

import { LiveTail } from "./LiveTail";

/** Whether an element is on screen or about to be, inside the page that scrolls it. */
function useNearby(initially: boolean) {
  const ref = useRef<HTMLLIElement>(null);
  const [nearby, setNearby] = useState(initially);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- IntersectionObserver on the tile
  useEffect(() => {
    const tile = ref.current;
    if (!tile) return;
    const observer = new IntersectionObserver(
      (entries) => setNearby(entries.at(-1)?.isIntersecting === true),
      { root: tile.closest("[data-live-scroll]"), rootMargin: "50% 0px" },
    );
    observer.observe(tile);
    return () => observer.disconnect();
  }, []);
  return [ref, nearby] as const;
}

/** One thread at work: what it does right now, where it is in its plan, and a line to it. */
export function LiveTile(props: {
  readonly tile: Tile;
  /** The key that puts the caret in this tile. */
  readonly digit: number | null;
  /** One-tap answers to a result. */
  readonly replies: ReadonlyArray<ReplyChip>;
  readonly onPutAway: () => void;
}) {
  const { kind, thread } = props.tile;
  const gt = useGT();
  const navigate = useNavigate();
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const member = useThreadCrew(threadRef);
  const project = useProject({ environmentId: thread.environmentId, projectId: thread.projectId });
  const [words, setWords] = useState("");
  const [tileRef, nearby] = useNearby(props.digit !== null);
  // Following a thread in full is costly, so only what can be seen, or is being written to, does.
  const follow = nearby || words !== "";
  const detail = Option.getOrNull(
    useEnvironmentThread(thread.environmentId, follow ? thread.id : null).data,
  );
  const question = useOpenQuestion(follow ? thread : undefined);
  const send = useSendThreadMessage();
  const interrupt = useAtomCommand(threadEnvironment.interruptTurn, { reportFailure: false });
  const [busy, setBusy] = useState(false);
  const steps = findLatestTaskList(detail)?.steps ?? [];
  const helpers = kind === "working" ? (thread.runningSubagentCount ?? 0) : 0;
  const run = thread.latestRun;
  const machine = useElsewhere(thread.environmentId);
  const name = isStaffThread(thread) ? gt`Lead` : thread.title;
  const open = () =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  const answer = async (value: string, how: "option" | "words") => {
    if (busy || value === "") return false;
    setBusy(true);
    const sent =
      question.waiting && (how === "option" || question.takesWords)
        ? await question.answer(value, how)
        : await send(threadRef, value);
    setBusy(false);
    return sent;
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await answer(words.trim(), "words")) setWords("");
  };
  const stop = async () => {
    const result = await interrupt({
      environmentId: thread.environmentId,
      input: { threadId: thread.id },
    });
    if (result._tag === "Failure")
      toastManager.add({ type: "error", title: gt`Could not stop ${{ thread: name }}` });
  };
  // Choices that do not fit here are made in the thread itself.
  const elsewhere = question.waiting && !question.takesWords;
  return (
    <li
      ref={tileRef}
      data-live-tile={thread.id}
      className="relative flex min-h-0 min-w-0 flex-col pt-12 contain-size motion-safe:animate-step-in"
    >
      <span className="absolute start-3 top-0">
        <CrewSprite member={member} pose={kind} className="size-13" />
      </span>
      <header className="absolute inset-x-0 top-0 flex h-12 items-end gap-1 ps-18 pe-1 pb-1.5">
        <button
          type="button"
          onClick={open}
          className="group/open flex min-w-0 cursor-pointer flex-col items-start rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="max-w-full truncate text-xs text-muted-foreground">
            {[project?.title, machine].filter(Boolean).join(" · ")}
          </span>
          <span className="flex max-w-full items-center gap-1 text-sm font-medium">
            <span className="truncate" dir={textDirection(name)}>
              {name}
            </span>
            <ChevronRightIcon
              aria-hidden
              className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-hover/open:translate-x-0.5"
            />
          </span>
        </button>
        <span className="ms-auto flex h-7 shrink-0 items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
          {kind === "needs" ? (
            <span className="font-medium text-warning-foreground">
              <T>Needs you</T>
            </span>
          ) : kind === "done" ? (
            <span className="font-medium text-success-foreground">
              {run?.status === "completed" ? <T>Finished</T> : <T>Stopped</T>}
            </span>
          ) : null}
          {run?.startedAt != null && kind !== "needs" ? (
            <AgentElapsed
              environmentId={thread.environmentId}
              agent={{
                status: kind === "working" ? "running" : "completed",
                startedAt: run.startedAt,
                completedAt: kind === "working" ? null : run.completedAt,
              }}
            />
          ) : null}
          {kind === "done" ? (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Put ${{ thread: name }} away`}
              title={gt`Put away`}
              onClick={props.onPutAway}
            >
              <CheckIcon />
            </Button>
          ) : kind === "needs" ? null : (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Stop ${{ thread: name }}`}
              title={gt`Stop`}
              onClick={() => void stop()}
            >
              <SquareIcon className="fill-current" />
            </Button>
          )}
        </span>
      </header>
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground transition-colors duration-300",
          kind === "needs" ? "border-warning/50" : "border-border",
        )}
      >
        {steps.length > 0 ? (
          <div
            role="img"
            aria-label={gt`${{ done: steps.filter(({ status }) => status === "completed").length }} of ${{ total: steps.length }} steps`}
            className="flex shrink-0 gap-0.5 px-3.5 pt-3"
          >
            {steps.map((step) => (
              <span
                key={step.id}
                className="h-1 min-w-px flex-1 overflow-hidden rounded-full bg-foreground/12"
              >
                <span
                  className={cn(
                    "block h-full origin-left rounded-full transition-[transform,background-color] duration-500 ease-out rtl:origin-right",
                    step.status === "completed"
                      ? "bg-success"
                      : step.status === "running"
                        ? "scale-x-50 bg-info"
                        : "scale-x-0 bg-info",
                  )}
                />
              </span>
            ))}
          </div>
        ) : null}
        <div className="flex min-h-0 flex-1 flex-col px-3.5 pt-3 pb-2.5">
          {detail === null ? null : (
            <LiveTail detail={detail} runId={run?.runId ?? null} done={kind === "done"} />
          )}
          {helpers > 0 ? (
            <p className="mt-2 shrink-0 text-xs text-info-foreground">
              {gt`${plural({ helpers }, { one: part`${{ helpers }} helper at work`, other: part`${{ helpers }} helpers at work` })}`}
            </p>
          ) : null}
        </div>
        {kind === "needs" ? (
          <div className="max-h-1/2 shrink-0 overflow-y-auto border-t border-border px-3.5 py-3 [&_section]:border-0 [&_section]:p-0">
            {question.approval !== undefined ? (
              <ChildApproval
                entry={{ thread: threadRef, title: thread.title, approval: question.approval }}
                onOpenThread={open}
              />
            ) : (
              <>
                <p className="text-sm font-medium wrap-anywhere">
                  {question.text ?? thread.runtime?.lastError ?? (
                    <T>It stopped before it was done.</T>
                  )}
                </p>
                <div className="mt-2 empty:hidden">
                  {question.options.length > 0 ? (
                    <ReplyChips
                      replies={question.options}
                      threadTitle={thread.title}
                      onSend={(value) => void answer(value, "option")}
                    />
                  ) : elsewhere ? (
                    <Button size="sm-pill" onClick={open}>
                      <T context="verb, reply to an agent's question">Answer</T>
                    </Button>
                  ) : null}
                </div>
              </>
            )}
          </div>
        ) : null}
        {kind === "done" ? (
          <div className="shrink-0 overflow-x-auto px-3.5 pb-2.5 [scrollbar-width:none]">
            <ReplyChips
              compact="row"
              replies={props.replies}
              threadTitle={thread.title}
              onSend={(value) => void answer(value, "words")}
            />
          </div>
        ) : null}
        {elsewhere ? null : (
          <form
            className="flex shrink-0 items-center gap-1.5 border-t border-border p-1.5 text-sm"
            onSubmit={(event) => void submit(event)}
          >
            <Input
              unstyled
              className="w-full min-w-0 flex-1"
              aria-label={gt`Message to ${{ thread: name }}`}
              placeholder={
                kind === "needs"
                  ? gt`Answer in your own words`
                  : kind === "done"
                    ? gt`What comes next?`
                    : gt`Steer it`
              }
              value={words}
              onChange={(event) => setWords(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") event.currentTarget.blur();
              }}
            />
            {words.trim() === "" ? (
              props.digit === null ? null : (
                <Kbd className="me-1 pointer-coarse:hidden">{props.digit}</Kbd>
              )
            ) : (
              <Button type="submit" size="icon-xs" aria-label={gt`Send`} disabled={busy}>
                <ArrowUpIcon />
              </Button>
            )}
          </form>
        )}
      </div>
    </li>
  );
}
