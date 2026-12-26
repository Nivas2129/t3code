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
import { pullRequestPage } from "@t3tools/shared/mergeList";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { ChevronRightIcon, Undo2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { create } from "zustand";

import { ChildApproval, ChildThreadApprovals } from "~/components/chat/ChildThreadApprovals";
import { Button } from "~/components/ui/button";
import { useChiefCrew, useChiefProjects, useChiefThreads, useCrew } from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useStableCallback } from "~/hooks/useStableCallback";
import { plainReply, useRunReply } from "~/hooks/useRunReply";
import { useSendThreadMessage } from "~/hooks/useSendThreadMessage";
import { useClientSettings } from "~/hooks/useSettings";
import { useMarkThreadVisited } from "~/hooks/useThreadActions";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { useProject } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";

import { PersonCard } from "../people/PersonCard";
import { peopleIn, usePeople, needsUser } from "../people/usePeople";
import { CardStack, type StackedCard } from "./CardStack";
import { ChiefTaskCard } from "./ChiefTaskCard";
import { crewById, type CrewMember } from "./crew";
import { CrewFace } from "./CrewSprite";
import { MergeListCard, MergeListDialog, mergeRows } from "./MergeList";
import { ReplyChips, UNDO_WINDOW_MS } from "./ReplyChips";
import { ReplyField, TaskCard, TaskCardArrow, taskCardTitle } from "./TaskCard";
import { cardId, cardKey, useChiefCards, useClearChiefCard, useMergeNotes } from "./useChiefCards";
import { useAccountSwitch } from "./useAccountSwitch";
import { useOpenQuestion } from "./useOpenQuestion";
import { useThreadCrew } from "./useThreadCrew";
import { useWorkingWords } from "./useWorkingWords";

type OpenThread = (threadId: ThreadId, environmentId?: EnvironmentId) => void;

const ROW_LIMIT = 3;
const DAY_MS = 86_400_000;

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
  readonly id: string;
  readonly thread: EnvironmentThreadShell;
  readonly member: CrewMember | undefined;
  readonly name: string;
  readonly words: string;
  /** Takes it back before it goes out. */
  readonly undo?: (() => void) | undefined;
}
const askKey = ({ thread, at }: Pick<StaffInboxEntry, "thread" | "at">) =>
  `${thread.environmentId}:${thread.id}:${at}`;
const finishedAt = (thread: EnvironmentThreadShell) =>
  thread.latestRun?.completedAt ?? thread.updatedAt;

function Ask(props: {
  readonly entry: StaffInboxEntry;
  /** What it asked in a message instead of through its question tool. */
  readonly said?: string | undefined;
  readonly onAnswered: (answer: Answer) => void;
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
  const [writing, setWriting] = useState(false);
  const [sending, setSending] = useState(false);
  const name = project?.title ?? thread.title;
  const failed = props.entry.reason === "failed";
  // Nothing holds these open, so the answer goes out as a message.
  const byMessage = failed || props.said !== undefined;
  const accounts = useAccountSwitch(thread);
  const options = failed
    ? [...accounts.chips, { text: "continue", label: gt`Continue` }]
    : question.options;
  const takesWords = byMessage || question.takesWords;
  const text = failed ? (thread.runtime?.lastError ?? "") : (props.said ?? question.text ?? "");
  const answer = async (value: string, how: "option" | "words") => {
    if (sending) return false;
    setSending(true);
    const sent = byMessage
      ? await (accounts.choose(value) ?? send(threadRef, value))
      : await question.answer(value, how);
    setSending(false);
    if (!sent) return false;
    if (byMessage)
      useAnswered.setState(({ at }) => ({ at: new Map(at).set(thread.id, Date.now()) }));
    const chosen = options.find((option) => option.text === value);
    props.onAnswered({
      id: askKey(props.entry),
      thread,
      member,
      name,
      words: chosen?.label ?? value,
    });
    return true;
  };
  // A helper's own question is answered where the helper works.
  const asker = question.helper ?? thread;
  const open = () => props.onOpenThread(asker.id, asker.environmentId);
  return (
    <TaskCard
      label={gt`${{ name }} needs you`}
      member={member}
      needsUser
      since={props.entry.at}
      title={
        <button type="button" onClick={open} className={taskCardTitle}>
          {name}
          <TaskCardArrow />
        </button>
      }
      from={isStaffThread(asker) ? undefined : asker.title}
      actions={
        // With no choices to tap, the field is the answer.
        writing || (takesWords && options.length === 0) ? (
          <ReplyField
            autoFocus={writing}
            placeholder={gt`Answer in your own words`}
            onSend={(words) => answer(words, "words")}
            onCancel={() => setWriting(false)}
          />
        ) : question.approval === undefined && thread.pendingSubagentRequest !== "approval" ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <ReplyChips
              replies={options}
              threadTitle={thread.title}
              onSend={(value) => void answer(value, "option")}
            />
            {takesWords ? (
              <Button size="sm-pill" variant="ghost-muted" onClick={() => setWriting(true)}>
                <T>Something else</T>
              </Button>
            ) : (
              <Button size="sm-pill" variant="outline" onClick={open}>
                <T context="verb, reply to an agent's question">Answer</T>
              </Button>
            )}
          </div>
        ) : null
      }
    >
      {question.approval !== undefined ? (
        <ChildApproval
          entry={{ thread: threadRef, title: thread.title, approval: question.approval }}
          onOpenThread={props.onOpenThread}
        />
      ) : thread.pendingSubagentRequest === "approval" ? (
        <ChildThreadApprovals threadRef={threadRef} onOpenThread={props.onOpenThread} />
      ) : (
        <p className="max-w-[72ch] wrap-anywhere whitespace-pre-line" dir={textDirection(text)}>
          {text !== "" ? (
            text
          ) : failed ? (
            <T>It stopped before it was done.</T>
          ) : (
            <T>Waiting for your go-ahead</T>
          )}
        </p>
      )}
    </TaskCard>
  );
}

/** Confirms an answer where its question stood, then folds away. */
function Answered(props: { readonly answer: Answer; readonly onDone: () => void }) {
  const { member, name, words, undo } = props.answer;
  const [open, setOpen] = useState(undo !== undefined);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns a timer: the way back closes when the answer goes out.
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setOpen(false), UNDO_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  return (
    <div
      role="status"
      className={cn("grid", open ? "motion-safe:animate-step-in" : "crew-answered")}
      // It is in full view already, so only the way out is left to play.
      style={undo === undefined || open ? undefined : { animationDelay: "-0.2s" }}
      onAnimationEnd={(event) => {
        // Coming in is an animation as well.
        if (!open && event.target === event.currentTarget) props.onDone();
      }}
    >
      <div className="flex min-h-0 min-w-0 items-center gap-2 overflow-hidden rounded-2xl bg-background/95 px-3 text-sm leading-8">
        {member ? <CrewFace member={member} lit className="m-0 size-5" /> : null}
        <span className="shrink-0 font-medium">{name}</span>
        <span className="min-w-0 truncate text-muted-foreground" dir={textDirection(words)}>
          {words}
        </span>
        {open ? (
          <span className="relative ms-auto shrink-0 overflow-hidden rounded-full">
            <span
              aria-hidden
              className="undo-countdown absolute inset-0 bg-primary/25"
              style={{ "--undo-window": `${UNDO_WINDOW_MS}ms` } as React.CSSProperties}
            />
            <Button
              size="sm-pill"
              variant="outline"
              onClick={() => {
                undo?.();
                props.onDone();
              }}
            >
              <Undo2Icon />
              <T>Undo</T>
            </Button>
          </span>
        ) : (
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
        )}
      </div>
    </div>
  );
}

/**
 * A result the chief or a lead reports on: cleared once the user has read that report. A lead that
 * ended on a question gets its answer from the stack, as nobody would see it otherwise.
 */
function Led(props: {
  readonly result: LedResult;
  readonly onAsks: (key: string, question: string | null) => void;
}) {
  const { thread, told } = props.result;
  const at = finishedAt(thread);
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
  const question = asks
    ? plainReply(
        reply
          .trim()
          .split(/\n{2,}/)
          .at(-1) ?? "",
      )
    : null;
  const key = askKey({ thread, at });
  const onAsks = useStableCallback(props.onAsks);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- each reply loads by itself, and the stack puts all of them in one order.
  useEffect(() => {
    if (question === null) return;
    onAsks(key, question);
    return () => onAsks(key, null);
  }, [key, question, onAsks]);
  return null;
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

/** Everything under way in one line, while cards have the room. */
function StillWorking(props: { readonly rows: ReadonlyArray<Row> }) {
  const crew = useCrew();
  return (
    <Link
      to="/live"
      className="group/crew flex h-9 min-w-0 items-center gap-2 rounded-2xl bg-background/95 px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-safe:animate-step-in"
    >
      <span aria-hidden className="flex shrink-0 -space-x-1.5 rtl:space-x-reverse">
        {props.rows.slice(0, ROW_LIMIT).map(({ thread, id }) => {
          const member = crew.get(thread.projectId);
          return member === undefined ? null : (
            <CrewFace key={id} member={member} lit className="m-0 size-5" />
          );
        })}
      </span>
      <span className="shrink-0 font-medium tabular-nums">
        <T>
          <Var>{props.rows.length}</Var> still working
        </T>
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground" dir="auto">
        {props.rows.map(({ name }) => name).join(", ")}
      </span>
      <ChevronRightIcon
        aria-hidden
        className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 group-hover/crew:translate-x-0.5 rtl:rotate-180"
      />
    </Link>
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
  const gt = useGT();
  const now = useNowMinute();
  const projects = useChiefProjects();
  const threads = useChiefThreads();
  const people = peopleIn(usePeople());
  const crew = useCrew();
  const chiefCrew = useChiefCrew();
  const primary = usePrimaryEnvironmentId();
  const chiefCards = useChiefCards();
  const mergeNotes = useMergeNotes();
  const clearCard = useClearChiefCard();
  const [listOpen, setListOpen] = useState(false);
  const [asked, setAsked] = useState<ReadonlyMap<string, string>>(new Map());
  const answeredAt = useAnswered((state) => state.at);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const beside = useRightPanelStore((state) => {
    const surface = selectActiveRightPanelSurface(state.byThreadKey, threadRef);
    return surface?.kind === "thread" ? surface.threadId : null;
  });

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
  const merges = role === "chief" ? mergeRows(threads, mergeNotes, now) : [];
  const ready = merges.filter(({ hold }) => hold === null);
  const readyPages = new Set(ready.map(({ page }) => page));
  const onListMerged = ({ page }: { readonly page: string }) => {
    const card = chiefCards.find(
      ({ pullRequest }) => pullRequest !== null && pullRequestPage(pullRequest) === page,
    );
    if (card !== undefined) void clearCard(threadRef.environmentId, card, true);
  };
  const askCard = (entry: StaffInboxEntry, said?: string): StackedCard => {
    const { thread } = entry;
    const project = projects.find(
      ({ id, environmentId }) => id === thread.projectId && environmentId === thread.environmentId,
    );
    const key = askKey(entry);
    return {
      id: key,
      key,
      needsUser: true,
      since: entry.at,
      title: project?.title ?? thread.title,
      member: thread.source.staffRole === "chief" ? chiefCrew : crew.get(thread.projectId),
      content: <Ask entry={entry} said={said} onAnswered={setAnswer} onOpenThread={onOpenThread} />,
    };
  };
  const cards: ReadonlyArray<StackedCard> = busy
    ? []
    : [
        ...asks.map((entry) => askCard(entry)),
        ...led.flatMap(({ thread }) => {
          const at = finishedAt(thread);
          const said = asked.get(askKey({ thread, at }));
          return said === undefined || thread.id === here?.id || thread.id === beside
            ? []
            : [askCard({ thread, reason: "question", at }, said)];
        }),
        ...people.flatMap((person): ReadonlyArray<StackedCard> => {
          const [first, ...more] = needsUser(person);
          if (first === undefined) return [];
          return [
            {
              id: person.id,
              key: more.at(-1)?.id ?? first.id,
              needsUser: true,
              since: first.createdAt,
              title: person.name,
              member: crewById(person.character),
              content: <PersonCard person={person} since={first.createdAt} />,
            },
          ];
        }),
        // The chief's cards belong to its own chat, where its words about them are.
        ...chiefCards
          .filter(
            ({ threadId, needs, projectId, pullRequest }) =>
              role === "chief" &&
              threadId === here?.id &&
              here.environmentId === primary &&
              // It only waits for a merge, and that is on the list.
              (needs === "answer" ||
                pullRequest === null ||
                !readyPages.has(pullRequestPage(pullRequest))) &&
              // A result its lead has a question about comes back once that is answered.
              (needs !== null ||
                !asks.some(
                  ({ thread }) =>
                    thread.source.staffRole === "lead" && thread.projectId === projectId,
                )),
          )
          .map((card): StackedCard => {
            const member =
              (card.projectId === null ? undefined : crew.get(card.projectId)) ?? chiefCrew;
            return {
              id: cardId(card),
              key: cardKey(card),
              needsUser: card.needs !== null,
              since: card.createdAt,
              title: card.title,
              member,
              content: (
                <ChiefTaskCard
                  threadRef={threadRef}
                  card={card}
                  member={member}
                  onAnswered={(words, undo) =>
                    here &&
                    setAnswer({
                      id: cardKey(card),
                      thread: here,
                      member,
                      name: card.title,
                      words,
                      undo,
                    })
                  }
                />
              ),
            };
          }),
        ...(ready.length === 0
          ? []
          : [
              {
                id: "merge-list",
                // One more to merge is no reason to bring back what the user put off.
                key: "merge-list",
                needsUser: true,
                since: ready.map(({ link }) => link.linkedAt).reduce((a, b) => (a > b ? a : b)),
                title: gt`Ready to merge`,
                member: chiefCrew,
                content: (
                  <MergeListCard
                    rows={merges}
                    member={chiefCrew}
                    since={ready.map(({ link }) => link.linkedAt).reduce((a, b) => (a < b ? a : b))}
                    onShowAll={() => setListOpen(true)}
                    onMerged={onListMerged}
                  />
                ),
              },
            ]),
      ];
  return (
    <div
      data-staff-desk
      className="relative isolate flex flex-col gap-2 has-[>:not([data-card-stage],.sr-only)]:pb-2"
    >
      {led.map((result) => (
        <Led
          key={askKey({ thread: result.thread, at: finishedAt(result.thread) })}
          result={result}
          onAsks={(key, question) =>
            setAsked((old) => {
              const next = new Map(old);
              if (question === null) next.delete(key);
              else next.set(key, question);
              return next;
            })
          }
        />
      ))}
      {answer === null ? null : (
        <Answered key={answer.id} answer={answer} onDone={() => setAnswer(null)} />
      )}
      <CardStack cards={cards} />
      {role === "chief" ? (
        <MergeListDialog
          chief={threadRef}
          rows={merges}
          open={listOpen}
          onOpenChange={setListOpen}
          onMerged={onListMerged}
        />
      ) : null}
      {rows.length === 0 ? null : rows.length > 1 && cards.length > 0 ? (
        <StillWorking rows={rows} />
      ) : (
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
                search={{ view: "watch" }}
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
      )}
    </div>
  );
}
