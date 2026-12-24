import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatCompactRelativeElapsed } from "@t3tools/client-runtime/relative-time";
import { resolveCrewFloor } from "@t3tools/client-runtime/state/crew-floor";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  endsInQuestion,
  isStaffThread,
  type LedResult,
  resolveLedResults,
  resolveStaffInbox,
  type StaffInboxEntry,
} from "@t3tools/client-runtime/state/staff-inbox";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { ArrowUpIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { create } from "zustand";

import { ChildApproval, ChildThreadApprovals } from "~/components/chat/ChildThreadApprovals";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { useChiefProjects, useChiefThreads } from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useStableCallback } from "~/hooks/useStableCallback";
import { plainReply, useRunReply } from "~/hooks/useRunReply";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { useClientSettings } from "~/hooks/useSettings";
import { useMarkThreadVisited } from "~/hooks/useThreadActions";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { useProject } from "~/state/entities";
import { textDirection } from "~/textDirection";

import { PersonCard } from "../people/PersonCard";
import { peopleIn, usePeople, waitingFrom } from "../people/usePeople";
import { CrewFace } from "./CrewSprite";
import { ReplyChips } from "./ReplyChips";
import { useOpenQuestion } from "./useOpenQuestion";
import { useThreadCrew } from "./useThreadCrew";
import { useWorkingWords } from "./useWorkingWords";

type OpenThread = (threadId: ThreadId, environmentId?: EnvironmentId) => void;

const ROW_LIMIT = 3;
const DAY_MS = 86_400_000;

/** What the user put off, until the app restarts. It stays in the Inbox either way. */
const useSetAside = create<{ readonly keys: ReadonlySet<string> }>(() => ({ keys: new Set() }));

/**
 * When the user answered a thread from here. Such an answer is a message to that thread, but the
 * user still hears how it went from whoever they were talking to.
 */
const useAnswered = create<{ readonly at: ReadonlyMap<string, number> }>(() => ({ at: new Map() }));
const CLOCK_SLACK_MS = 5_000;

interface Row {
  readonly thread: EnvironmentThreadShell;
  readonly name: string;
  readonly id: string;
  readonly since: string;
}

interface Answer {
  readonly thread: EnvironmentThreadShell;
  readonly name: string;
  readonly words: string;
}
const askKey = ({ thread, at }: StaffInboxEntry) => `${thread.environmentId}:${thread.id}:${at}`;

function Ask(props: {
  readonly entry: StaffInboxEntry;
  /** What it asked in a message instead of through its question tool. */
  readonly said?: string;
  readonly count: number;
  readonly onAnswered: (answer: Answer) => void;
  readonly onSetAside: () => void;
  readonly onOpenThread: OpenThread;
}) {
  const gt = useGT();
  const { thread } = props.entry;
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const member = useThreadCrew(threadRef);
  const project = useProject({
    environmentId: thread.environmentId,
    projectId: thread.projectId,
  });
  const question = useOpenQuestion(thread);
  const send = useSendThreadMessage();
  const [words, setWords] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const name = project?.title ?? thread.title;
  const failed = props.entry.reason === "failed";
  // Nothing holds these open, so the answer goes out as a message.
  const byMessage = failed || props.said !== undefined;
  const options = failed ? [{ text: "continue", label: gt`Continue` }] : question.options;
  const takesWords = byMessage || question.takesWords;
  // With no choices to tap, the field is the answer.
  const writing = words !== null || (takesWords && options.length === 0);
  const text = failed ? (thread.runtime?.lastError ?? "") : (props.said ?? question.text ?? "");
  const answer = async (value: string, how: "option" | "words") => {
    if (sending || value.trim() === "") return;
    setSending(true);
    const sent = byMessage
      ? await send(threadRef, value.trim())
      : await question.answer(value.trim(), how);
    setSending(false);
    if (!sent) return;
    setWords(null);
    if (byMessage)
      useAnswered.setState(({ at }) => ({ at: new Map(at).set(thread.id, Date.now()) }));
    const chosen = options.find((option) => option.text === value);
    props.onAnswered({ thread, name, words: chosen?.label ?? value.trim() });
  };
  const staff = isStaffThread(thread);
  return (
    <section
      aria-label={gt`${{ name }} needs you`}
      className="rounded-2xl border border-border bg-card p-3 text-card-foreground shadow-lg/5 motion-safe:animate-step-in"
    >
      <header className="flex min-w-0 items-center gap-2 text-sm">
        {member ? <CrewFace member={member} lit className="m-0 size-7" /> : null}
        <button
          type="button"
          onClick={() => props.onOpenThread(thread.id, thread.environmentId)}
          className="group/open flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="shrink-0 font-medium">{name}</span>
          {staff ? null : (
            <span
              className="min-w-0 truncate text-muted-foreground"
              dir={textDirection(thread.title)}
            >
              {thread.title}
            </span>
          )}
          <ChevronRightIcon
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-hover/open:translate-x-0.5"
          />
        </button>
        <span className="ms-auto flex shrink-0 items-center gap-1">
          {props.count > 1 ? (
            <span className="text-xs tabular-nums text-muted-foreground">
              <T>
                <Var>{props.count - 1}</Var> more after this
              </T>
            </span>
          ) : null}
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Not now`}
            title={gt`Not now`}
            onClick={props.onSetAside}
          >
            <XIcon />
          </Button>
        </span>
      </header>
      <div className="mt-2 max-h-64 overflow-y-auto [&_section]:border-0 [&_section]:p-0">
        {question.approval !== undefined ? (
          <ChildApproval
            entry={{ thread: threadRef, title: thread.title, approval: question.approval }}
            onOpenThread={props.onOpenThread}
          />
        ) : thread.pendingSubagentRequest === "approval" ? (
          <ChildThreadApprovals threadRef={threadRef} onOpenThread={props.onOpenThread} />
        ) : (
          <p
            className="max-w-[72ch] text-sm wrap-anywhere whitespace-pre-line"
            dir={textDirection(text)}
          >
            {text !== "" ? (
              text
            ) : failed ? (
              <T>It stopped before it was done.</T>
            ) : (
              <T>Waiting for your go-ahead</T>
            )}
          </p>
        )}
      </div>
      {writing ? (
        <form
          className="mt-3 flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            void answer(words ?? "", "words");
          }}
        >
          <Input
            size="sm"
            // Only a tap on "Something else" asks for the caret.
            autoFocus={words !== null}
            aria-label={gt`Your answer`}
            placeholder={gt`Answer in your own words`}
            value={words ?? ""}
            onChange={(event) => setWords(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.stopPropagation();
              setWords(null);
            }}
          />
          <Button
            type="submit"
            size="icon-sm"
            aria-label={gt`Send answer`}
            disabled={sending || (words ?? "").trim() === ""}
          >
            <ArrowUpIcon />
          </Button>
        </form>
      ) : question.approval === undefined && thread.pendingSubagentRequest !== "approval" ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <ReplyChips
            replies={options}
            threadTitle={thread.title}
            onSend={(value) => void answer(value, "option")}
          />
          {takesWords ? (
            <Button size="sm-pill" variant="ghost-muted" onClick={() => setWords("")}>
              <T>Something else</T>
            </Button>
          ) : (
            <Button
              size="sm-pill"
              variant="outline"
              onClick={() => props.onOpenThread(thread.id, thread.environmentId)}
            >
              <T context="verb, reply to an agent's question">Answer</T>
            </Button>
          )}
        </div>
      ) : null}
    </section>
  );
}

/** Confirms an answer where its question stood, then folds away. */
function Answered(props: { readonly answer: Answer; readonly onDone: () => void }) {
  const { thread, name, words } = props.answer;
  const member = useThreadCrew(scopeThreadRef(thread.environmentId, thread.id));
  return (
    <div
      role="status"
      className="crew-answered grid"
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) props.onDone();
      }}
    >
      <div className="flex min-h-0 min-w-0 items-center gap-2 overflow-hidden px-3 text-sm leading-8">
        {member ? <CrewFace member={member} lit className="m-0 size-5" /> : null}
        <span className="shrink-0 font-medium">{name}</span>
        <span className="min-w-0 truncate text-muted-foreground" dir={textDirection(words)}>
          {words}
        </span>
        <svg aria-hidden viewBox="0 0 20 20" className="size-5 shrink-0">
          <path
            d="M6.3 10.3l2.5 2.4 4.9-5"
            fill="none"
            strokeWidth={1.8}
            strokeDasharray="12"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-success-foreground motion-safe:animate-check-draw"
          />
        </svg>
      </div>
    </div>
  );
}

/**
 * A result the chief or a lead reports on: cleared once the user has read that report. A lead that
 * ended on a question gets its answer here, as nobody would see it otherwise.
 */
function Led(props: {
  readonly result: LedResult;
  readonly hidden: boolean;
  readonly onAnswered: (answer: Answer) => void;
  readonly onSetAside: (entry: StaffInboxEntry) => void;
  readonly onOpenThread: OpenThread;
}) {
  const { thread, told } = props.result;
  const at = thread.latestRun?.completedAt ?? thread.updatedAt;
  const reply = useRunReply(thread);
  // A worker's question is for its lead, which the result woke.
  const asks = reply !== null && isStaffThread(thread) && endsInQuestion(reply);
  const clear = told && reply !== null && !asks;
  const markVisited = useMarkThreadVisited();
  const onClear = useStableCallback(() =>
    markVisited(scopeThreadRef(thread.environmentId, thread.id), at),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records on the server that this result was heard.
  useEffect(() => {
    if (clear) onClear();
  }, [clear, onClear]);
  if (!asks || props.hidden) return null;
  const entry = { thread, reason: "question", at } as const;
  return (
    <Ask
      entry={entry}
      said={plainReply(
        reply
          .trim()
          .split(/\n{2,}/)
          .at(-1) ?? "",
      )}
      count={1}
      onAnswered={props.onAnswered}
      onSetAside={() => props.onSetAside(entry)}
      onOpenThread={props.onOpenThread}
    />
  );
}

function WorkingRow(props: {
  readonly thread: EnvironmentThreadShell;
  readonly name: string;
  readonly onOpenThread: OpenThread;
}) {
  const m = useMessages();
  const { thread } = props;
  const now = Date.parse(useNowMinute());
  const member = useThreadCrew(scopeThreadRef(thread.environmentId, thread.id));
  const { text } = useWorkingWords(thread);
  const startedAt = thread.latestRun?.startedAt ?? null;
  const elapsed = startedAt === null ? 0 : now - Date.parse(startedAt);
  return (
    <li className="motion-safe:animate-step-in">
      <button
        type="button"
        onClick={() => props.onOpenThread(thread.id, thread.environmentId)}
        className="group/crew flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {member ? <CrewFace member={member} lit className="m-0 size-5" /> : null}
        <span className="max-w-2/5 shrink-0 truncate font-medium" dir={textDirection(props.name)}>
          {props.name}
        </span>
        <span
          key={text}
          className="min-w-0 flex-1 truncate text-muted-foreground motion-safe:animate-step-in"
          dir={textDirection(text)}
        >
          {text !== "" ? text : isStaffThread(thread) ? <T>Working on it</T> : thread.title}
        </span>
        {elapsed >= 60_000 ? (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {formatCompactRelativeElapsed(elapsed, m)}
          </span>
        ) : null}
      </button>
    </li>
  );
}

/**
 * What the crew needs and is doing, above the composer: the user answers and follows along without
 * leaving the conversation they are in.
 */
export function StaffDesk(props: {
  readonly threadRef: ScopedThreadRef | null;
  readonly onOpenThread: OpenThread;
}) {
  const enabled = useClientSettings((settings) => settings.chiefOfStaffEnabled);
  return enabled && props.threadRef !== null ? (
    <Desk threadRef={props.threadRef} onOpenThread={props.onOpenThread} />
  ) : null;
}

function Desk(props: { readonly threadRef: ScopedThreadRef; readonly onOpenThread: OpenThread }) {
  const { threadRef, onOpenThread } = props;
  const now = useNowMinute();
  const projects = useChiefProjects();
  const threads = useChiefThreads();
  const people = peopleIn(usePeople());
  const setAside = useSetAside((state) => state.keys);
  const answeredAt = useAnswered((state) => state.at);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const beside = useRightPanelStore((state) => {
    const surface = selectActiveRightPanelSurface(state.byThreadKey, threadRef);
    return surface?.kind === "thread" ? surface.threadId : null;
  });
  const putOff = (entry: StaffInboxEntry) =>
    useSetAside.setState(({ keys }) => ({ keys: new Set([...keys, askKey(entry)]) }));

  const here = threads.find(
    (thread) =>
      thread.id === threadRef.threadId && thread.environmentId === threadRef.environmentId,
  );
  const asks = resolveStaffInbox(threads, { now }).focus.filter(
    ({ thread, at }) =>
      thread !== here &&
      thread.id !== beside &&
      // An old thread of the user's own that never got its answer is no reason to interrupt.
      (isStaffThread(thread) ||
        thread.source.createdBy === "agent" ||
        Date.parse(now) - Date.parse(at) < DAY_MS),
  );
  // The question of the thread on screen stands right below and goes first.
  const busy = here?.hasPendingUserInput === true || here?.hasPendingApprovals === true;
  const open = busy ? [] : asks.filter((entry) => !setAside.has(askKey(entry)));
  const led = resolveLedResults(
    threads.map((thread) => {
      const at = answeredAt.get(thread.id);
      return at !== undefined &&
        Date.parse(thread.latestUserAuthoredMessageAt ?? "") < at + CLOCK_SLACK_MS
        ? { ...thread, latestUserAuthoredMessageAt: null }
        : thread;
    }),
  );
  const role = here?.source.staffRole;
  const rows =
    role === undefined
      ? []
      : Object.values(resolveCrewFloor(projects, threads, { now }).stations)
          .flat()
          .flatMap(({ project, lines }): ReadonlyArray<Row> => {
            const moving = lines.flatMap(({ kind, thread }) =>
              kind === "working" ? [thread] : [],
            );
            const workers = moving.filter((thread) => !isStaffThread(thread));
            if (role === "lead")
              return project.id === here?.projectId && project.environmentId === here.environmentId
                ? workers.map((thread) => ({
                    thread,
                    name: thread.title,
                    id: thread.id,
                    since: thread.createdAt,
                  }))
                : [];
            // The worker knows what is happening; the lead only waits for it.
            const thread = workers[0] ?? moving[0];
            return thread === undefined
              ? []
              : [{ thread, name: project.title, id: project.id, since: project.createdAt }];
          })
          .filter(
            ({ thread }) =>
              thread.id !== beside &&
              // Its answer is still on show in the same place.
              thread.projectId !== answer?.thread.projectId,
          )
          // A row keeps its place and its element, whichever thread speaks for it.
          .sort((left, right) => left.since.localeCompare(right.since));
  const first = open[0];
  const writer = people.find((person) => waitingFrom(person).some(({ id }) => !setAside.has(id)));
  return (
    <div data-staff-desk className="flex flex-col gap-2 not-empty:pb-2">
      {rows.length > 0 ? (
        <ul className="rounded-2xl bg-background/95 p-1">
          {rows.slice(0, ROW_LIMIT).map(({ thread, name, id }) => (
            <WorkingRow
              key={`${thread.environmentId}:${id}`}
              thread={thread}
              name={name}
              onOpenThread={onOpenThread}
            />
          ))}
          {rows.length > 1 ? (
            <li>
              <Link
                to="/live"
                className="flex h-7 items-center rounded-lg px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                {rows.length > ROW_LIMIT ? (
                  <T>
                    <Var>{rows.length - ROW_LIMIT}</Var> more working, watch them live
                  </T>
                ) : (
                  <T>Watch them live</T>
                )}
              </Link>
            </li>
          ) : null}
        </ul>
      ) : null}
      {answer === null ? null : (
        <Answered key={answer.thread.id} answer={answer} onDone={() => setAnswer(null)} />
      )}
      {led.map((result) => {
        const { thread } = result;
        const key = `${thread.environmentId}:${thread.id}:${thread.latestRun?.completedAt}`;
        // One question at a time.
        const hidden =
          busy ||
          first !== undefined ||
          thread.id === here?.id ||
          thread.id === beside ||
          setAside.has(key);
        return (
          <Led
            key={key}
            result={result}
            hidden={hidden}
            onAnswered={setAnswer}
            onSetAside={putOff}
            onOpenThread={onOpenThread}
          />
        );
      })}
      {first !== undefined ? (
        <Ask
          key={askKey(first)}
          entry={first}
          count={open.length}
          onAnswered={setAnswer}
          onSetAside={() => putOff(first)}
          onOpenThread={onOpenThread}
        />
      ) : writer !== undefined && !busy ? (
        <PersonCard
          key={writer.id}
          person={writer}
          onSetAside={() =>
            useSetAside.setState(({ keys }) => ({
              keys: new Set([...keys, ...waitingFrom(writer).map(({ id }) => id)]),
            }))
          }
        />
      ) : asks.length > 0 && !busy ? (
        <span className="self-center">
          <Button
            size="sm-pill"
            variant="outline"
            onClick={() => useSetAside.setState({ keys: new Set() })}
          >
            <span aria-hidden className="size-1.5 rounded-full bg-warning" />
            <T>
              <Var>{asks.length}</Var> waiting for you
            </T>
          </Button>
        </span>
      ) : null}
    </div>
  );
}
