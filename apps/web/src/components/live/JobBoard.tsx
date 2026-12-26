import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  formatCompactRelativeElapsed,
  formatCompactRelativeTime,
} from "@t3tools/client-runtime/relative-time";
import { resolveCrewFloor } from "@t3tools/client-runtime/state/crew-floor";
import {
  type BoardJob,
  type BoardResult,
  resolveJobBoard,
} from "@t3tools/client-runtime/state/job-board";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  isStaffThread,
  resolveStaffInbox,
  type StaffInboxEntry,
} from "@t3tools/client-runtime/state/staff-inbox";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { MachineJob, MachineJobAction, MachineJobWait } from "@t3tools/contracts/machineJobs";
import { pullRequestPage, resolveMergeSteps } from "@t3tools/shared/mergeList";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { ChevronDownIcon, HourglassIcon, PauseIcon, PlayIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { CrewFace } from "~/components/overview/CrewSprite";
import { Stop } from "~/components/overview/HandedOver";
import { MergeListDialog, mergeRows } from "~/components/overview/MergeList";
import {
  useChiefCards,
  useClearChiefCard,
  useHandOvers,
  useMergeNotes,
} from "~/components/overview/useChiefCards";
import { useOpenQuestion } from "~/components/overview/useOpenQuestion";
import { useWorkingWords } from "~/components/overview/useWorkingWords";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import {
  useChiefCrew,
  useChiefProjects,
  useChiefs,
  useChiefThreads,
  useCrew,
} from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { usePrimarySettings, useUpdatePrimarySettings } from "~/hooks/useSettings";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { cn } from "~/lib/utils";
import { useProject, useQuietThreadShells } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQueryData } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** Where the beams get a mark, as far as they reach. */
const MARKS = [0.25, 1, 3, 6, 12, 24, 48].map((hours) => hours * HOUR_MS);
/** Closer together, their names run into each other. */
const MARK_GAP = 0.14;
/** A job that only just began can still be seen. */
const SHORTEST = 0.04;
const RESULTS_AT_FIRST = 8;

type OpenThread = (thread: {
  readonly id: ThreadId;
  readonly environmentId: EnvironmentId;
}) => void;

const NO_JOBS: ReadonlyArray<MachineJob> = [];

/** The line of builds and tests on this computer. */
function useMachineJobs(environmentId: EnvironmentId) {
  const live = useEnvironmentQueryData(
    serverEnvironment.machineJobsLive({ environmentId, input: {} }),
  );
  return {
    held: live?.held ?? false,
    waitsFor: live?.waitsFor ?? null,
    jobs: live?.jobs ?? NO_JOBS,
  };
}

function Section(props: {
  readonly title: ReactNode;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="min-w-0">
      <header className="flex h-8 items-center gap-3">
        <h2 className="text-sm font-semibold">{props.title}</h2>
        <div className="ms-auto min-w-0">{props.aside}</div>
      </header>
      {props.children}
    </section>
  );
}

const lineTitle =
  "cursor-pointer rounded-sm text-start text-sm leading-snug font-medium text-pretty wrap-anywhere outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** One thing that only the user can move on. */
function YoursLine(props: {
  readonly projectId: ProjectId | null;
  readonly title: string;
  readonly line: string;
  readonly onOpen: (event: React.MouseEvent<HTMLElement>) => void;
  readonly action: ReactNode;
}) {
  const crew = useCrew();
  const chief = useChiefCrew();
  const member = (props.projectId === null ? undefined : crew.get(props.projectId)) ?? chief;
  return (
    <li className="group/crew flex min-w-0 items-start gap-2.5 py-2.5 motion-safe:animate-step-in">
      {member === undefined ? null : <CrewFace member={member} lit className="m-0" />}
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={props.onOpen}
          className={lineTitle}
          dir={textDirection(props.title)}
        >
          {props.title}
        </button>
        {props.line === "" ? null : (
          <p className="mt-0.5 line-clamp-3 text-sm text-muted-foreground wrap-anywhere" dir="auto">
            {props.line}
          </p>
        )}
      </div>
      <span className="shrink-0">{props.action}</span>
    </li>
  );
}

function AskLine(props: { readonly entry: StaffInboxEntry; readonly onOpen: OpenThread }) {
  const { thread, reason } = props.entry;
  const gt = useGT();
  const question = useOpenQuestion(thread);
  const project = useProject({ environmentId: thread.environmentId, projectId: thread.projectId });
  const failed = reason === "failed";
  const open = () => props.onOpen(question.helper ?? thread);
  return (
    <YoursLine
      projectId={thread.projectId}
      title={isStaffThread(thread) ? (project?.title ?? thread.title) : thread.title}
      line={
        failed
          ? (thread.runtime?.lastError ?? gt`It stopped before it was done.`)
          : (question.text ?? gt`Waiting for your go-ahead`)
      }
      onOpen={open}
      action={
        <Button size="sm-pill" variant="outline" onClick={open}>
          {failed ? <T>Open</T> : <T context="verb, reply to an agent's question">Answer</T>}
        </Button>
      }
    />
  );
}

function MergeStepLine(props: {
  readonly environmentId: EnvironmentId;
  readonly step: ReturnType<typeof resolveMergeSteps>[number];
}) {
  const { environmentId, step } = props;
  const gt = useGT();
  const openLink = useOpenPrLink(scopeThreadRef(environmentId, step.threadId));
  const finish = useAtomCommand(serverEnvironment.mergeStepDone, { label: "tick a step" });
  const [busy, setBusy] = useState(false);
  return (
    <YoursLine
      projectId={step.projectId}
      title={step.step}
      line={gt`#${{ number: step.number }} is merged: ${{ gain: step.gain }}`}
      onOpen={(event) => openLink(event, step.url)}
      action={
        <Button
          size="sm-pill"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await finish({ environmentId, input: { url: step.url } });
            setBusy(false);
          }}
        >
          <T context="button, the user has done this step">Done</T>
        </Button>
      }
    />
  );
}

/** All that waits for the user, in the order it is best dealt with. */
function Yours(props: {
  readonly environmentId: EnvironmentId;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly chiefId: ThreadId | undefined;
  readonly now: string;
  readonly onOpen: OpenThread;
}) {
  const { environmentId, threads, chiefId, now, onOpen } = props;
  const gt = useGT();
  const cards = useChiefCards();
  const notes = useMergeNotes();
  const clearCard = useClearChiefCard();
  const [listOpen, setListOpen] = useState(false);
  const asks = resolveStaffInbox(threads, { now }).focus;
  const merges = mergeRows(threads, notes, now);
  const ready = merges.filter(({ hold }) => hold === null);
  const readyPages = new Set(ready.map(({ page }) => page));
  const steps = resolveMergeSteps(
    threads.filter((thread) => thread.environmentId === environmentId),
    notes,
  );
  const own = cards.filter(
    ({ threadId, needs, pullRequest }) =>
      needs !== null &&
      (chiefId === undefined || threadId === chiefId) &&
      // It is one of those to merge.
      (needs === "answer" || pullRequest === null || !readyPages.has(pullRequestPage(pullRequest))),
  );
  const listChief = chiefId ?? threads.find(({ source }) => source.staffRole === "chief")?.id;
  const empty = asks.length + own.length + ready.length + steps.length === 0;
  return (
    <Section title={<T context="heading, what waits for the user">Yours</T>}>
      {empty ? (
        <p className="py-2 text-sm text-muted-foreground">
          <T>Nothing waits for you.</T>
        </p>
      ) : (
        <ul className="divide-y divide-border/60">
          {asks.map((entry) => (
            <AskLine
              key={`${entry.thread.environmentId}:${entry.thread.id}`}
              entry={entry}
              onOpen={onOpen}
            />
          ))}
          {own.map((card) => {
            const open = () => onOpen({ id: card.threadId, environmentId });
            return (
              <YoursLine
                key={`${card.threadId}:${card.task}`}
                projectId={card.projectId}
                title={card.title}
                line={card.line}
                onOpen={open}
                action={
                  <Button size="sm-pill" variant="outline" onClick={open}>
                    {card.needs === "answer" ? (
                      <T context="verb, reply to an agent's question">Answer</T>
                    ) : (
                      <T>Open</T>
                    )}
                  </Button>
                }
              />
            );
          })}
          {steps.map((step) => (
            <MergeStepLine key={step.url} environmentId={environmentId} step={step} />
          ))}
          {ready.length === 0 ? null : (
            <YoursLine
              projectId={null}
              title={
                ready.length === 1
                  ? gt`1 pull request ready to merge`
                  : gt`${{ count: ready.length }} pull requests ready to merge`
              }
              line={ready
                .slice(0, 3)
                .map(({ note, link }) => note?.gain ?? link.snapshot.title)
                .join(" · ")}
              onOpen={() => setListOpen(true)}
              action={
                <Button size="sm-pill" variant="outline" onClick={() => setListOpen(true)}>
                  <T context="button, look at the pull requests to merge">Look</T>
                </Button>
              }
            />
          )}
        </ul>
      )}
      {listChief === undefined ? null : (
        <MergeListDialog
          chief={scopeThreadRef(environmentId, listChief)}
          rows={merges}
          open={listOpen}
          onOpenChange={setListOpen}
          onMerged={({ page }) => {
            const card = cards.find(
              ({ pullRequest }) => pullRequest !== null && pullRequestPage(pullRequest) === page,
            );
            if (card !== undefined) void clearCard(environmentId, card, true);
          }}
        />
      )}
    </Section>
  );
}

/** What a thread at work does right now, or what it waits for. */
function useStep(thread: EnvironmentThreadShell, jobs: ReadonlyArray<MachineJob>) {
  const gt = useGT();
  const { text, steps, done } = useWorkingWords(thread);
  const own = jobs.find(({ threadId }) => threadId === thread.id);
  const place =
    own === undefined || own.startedAt !== null
      ? 0
      : jobs.filter(({ startedAt }) => startedAt === null).indexOf(own) + 1;
  return {
    /** Nothing happens before others are done. */
    waits: place > 0,
    text:
      own !== undefined && place > 0
        ? gt`Waits its turn for ${{ job: own.title }}, number ${{ place }} in line`
        : text !== ""
          ? text
          : (own?.title ?? gt`Working on it`),
    steps: steps.length > 1 ? `${done}/${steps.length}` : null,
  };
}

function JobRow(props: {
  readonly job: BoardJob;
  /** From the edge that is now, 0 to 1. */
  readonly reach: number;
  readonly now: number;
  readonly jobs: ReadonlyArray<MachineJob>;
  readonly onOpen: OpenThread;
}) {
  const { thread, title, since } = props.job;
  const m = useMessages();
  const member = useCrew().get(thread.projectId);
  const project = useProject({ environmentId: thread.environmentId, projectId: thread.projectId });
  const step = useStep(thread, props.jobs);
  const elapsed = Math.max(0, props.now - Date.parse(since));
  return (
    <li
      className="group/crew relative min-w-0 motion-safe:animate-step-in"
      style={{ "--crew": member?.color ?? "var(--muted-foreground)" } as CSSProperties}
    >
      {step.waits ? null : (
        <span
          aria-hidden
          className="job-glow pointer-events-none absolute end-0 bottom-0 h-full"
          style={{ width: `${props.reach * 100}%` }}
        />
      )}
      <button
        type="button"
        onClick={() => props.onOpen(thread)}
        className="relative flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-sm pt-3 pe-3 pb-3.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {member ? <CrewFace member={member} lit className="m-0 mt-0.5 size-7" /> : null}
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-3">
            <span className="min-w-0 truncate font-medium" dir={textDirection(title)}>
              {title}
            </span>
            <span className="ms-auto max-w-40 shrink-0 truncate text-xs text-muted-foreground max-sm:hidden">
              {project?.title}
            </span>
            {elapsed < MINUTE_MS ? null : (
              <span className="shrink-0 text-xs tabular-nums max-sm:ms-auto">
                {formatCompactRelativeElapsed(elapsed, m)}
              </span>
            )}
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 pe-14 text-sm text-muted-foreground">
            {step.waits ? <HourglassIcon aria-hidden className="size-3.5 shrink-0" /> : null}
            {step.steps === null ? null : (
              <span className="shrink-0 text-xs tabular-nums">{step.steps}</span>
            )}
            <span
              key={step.text}
              className="min-w-0 truncate motion-safe:animate-step-in"
              dir={textDirection(step.text)}
            >
              {step.text}
            </span>
          </span>
        </span>
      </button>
      <span className="absolute end-1 bottom-2.5 opacity-0 transition-opacity group-focus-within/crew:opacity-100 group-hover/crew:opacity-100 pointer-coarse:opacity-100">
        <Stop name={title} threads={[thread]} />
      </span>
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute end-0 bottom-0",
          step.waits ? "border-t border-dashed border-muted-foreground/50" : "job-beam",
        )}
        style={{ width: `${props.reach * 100}%` }}
      />
      {step.waits ? null : (
        <span
          key={step.text}
          aria-hidden
          className="job-beam-head pointer-events-none absolute end-0 -bottom-0.5 size-1 rounded-full"
        />
      )}
    </li>
  );
}

/** Not begun yet, so it has no light. */
function QueuedRow(props: { readonly job: BoardJob; readonly onOpen: OpenThread }) {
  const { thread, title } = props.job;
  const member = useCrew().get(thread.projectId);
  return (
    <li className="group/crew min-w-0 border-b border-border/60">
      <button
        type="button"
        onClick={() => props.onOpen(thread)}
        className="flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-sm py-2.5 text-start text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {member ? <CrewFace member={member} className="m-0 size-7" /> : null}
        <span className="min-w-0 truncate" dir={textDirection(title)}>
          {title}
        </span>
        <span className="ms-auto shrink-0 text-xs">
          <T>Next, after what it is on now</T>
        </span>
      </button>
    </li>
  );
}

/**
 * Every job as a beam of light that ends now and began when the user asked for it, so that the
 * ones that take long stand out without reading a number.
 */
function UnderWay(props: {
  readonly rows: ReadonlyArray<BoardJob>;
  readonly jobs: ReadonlyArray<MachineJob>;
  readonly now: number;
  readonly onOpen: OpenThread;
}) {
  const m = useMessages();
  const { rows, now } = props;
  const working = rows.filter(({ kind }) => kind === "working");
  const longest = Math.max(HOUR_MS, ...working.map(({ since }) => now - Date.parse(since)));
  // Minutes matter at first and hours later, so the scale slows down as it goes back.
  const reach = (elapsed: number) =>
    Math.min(1, Math.max(SHORTEST, Math.sqrt(Math.max(0, elapsed) / longest)));
  const marks: Array<number> = [];
  let last = 0;
  for (const elapsed of MARKS) {
    const at = reach(elapsed);
    if (elapsed >= longest || at - last < MARK_GAP || at > 1 - MARK_GAP / 2) continue;
    marks.push(elapsed);
    last = at;
  }
  return (
    <Section
      title={<T context="heading, work that goes on now">Under way</T>}
      aside={
        rows.length === 0 ? null : (
          <span className="text-sm tabular-nums text-muted-foreground">{rows.length}</span>
        )
      }
    >
      {rows.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">
          <T>Nobody is at work.</T>
        </p>
      ) : (
        <>
          {working.length === 0 ? null : (
            <div
              aria-hidden
              className="relative h-5 text-xs tabular-nums text-muted-foreground/80 select-none"
            >
              <span className="absolute end-0">
                <T context="end of a time scale, this moment">now</T>
              </span>
              {marks.map((elapsed) => (
                <span
                  key={elapsed}
                  className="absolute translate-x-1/2 rtl:-translate-x-1/2"
                  style={{ insetInlineEnd: `${reach(elapsed) * 100}%` }}
                >
                  {formatCompactRelativeElapsed(elapsed, m)}
                </span>
              ))}
            </div>
          )}
          {/* The edge where every beam has arrived is now. */}
          <ul className="border-e border-border">
            {rows.map((job) =>
              job.kind === "queued" ? (
                <QueuedRow key={job.key} job={job} onOpen={props.onOpen} />
              ) : (
                <JobRow
                  key={job.key}
                  job={job}
                  reach={reach(now - Date.parse(job.since))}
                  now={now}
                  jobs={props.jobs}
                  onOpen={props.onOpen}
                />
              ),
            )}
          </ul>
        </>
      )}
    </Section>
  );
}

function WaitReason(props: { readonly reason: MachineJobWait }) {
  switch (props.reason) {
    case "held":
      return <T>You keep new ones from starting.</T>;
    case "turn":
      return <T>The next one starts when one of these ends.</T>;
    case "disk":
      return <T>The next one waits for free space on the disk.</T>;
    case "memory":
      return <T>The next one waits for free memory.</T>;
    case "busy":
      return <T>The next one waits until the computer is less busy.</T>;
  }
}

/** Builds and tests of every project, which take turns on this computer. */
function MachineLine(props: {
  readonly environmentId: EnvironmentId;
  readonly line: ReturnType<typeof useMachineJobs>;
  readonly titles: ReadonlyMap<ThreadId, EnvironmentThreadShell>;
  readonly now: number;
  readonly onOpen: OpenThread;
}) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, line } = props;
  const enabled = usePrimarySettings((settings) => settings.machineJobs);
  const update = useUpdatePrimarySettings();
  const act = useAtomCommand(serverEnvironment.actOnMachineJob, { label: "move a job" });
  if (!enabled && line.jobs.length === 0) return null;
  const waiting = line.jobs.filter(({ startedAt }) => startedAt === null);
  const actOn = (job: MachineJob, action: MachineJobAction) =>
    void act({ environmentId, input: { id: job.id, action } });
  return (
    <Section
      title={<T>Builds and tests</T>}
      aside={
        <Button
          size="xs"
          variant="ghost-muted"
          aria-pressed={line.held}
          onClick={() => void update({ machineJobsHeld: !line.held })}
        >
          {line.held ? <PlayIcon /> : <PauseIcon />}
          {line.held ? <T>Let them start</T> : <T>Hold new ones</T>}
        </Button>
      }
    >
      <p className="pb-1 text-sm text-pretty text-muted-foreground" role="status">
        {line.held ? (
          <WaitReason reason="held" />
        ) : line.waitsFor !== null ? (
          <WaitReason reason={line.waitsFor} />
        ) : line.jobs.length === 0 ? (
          <T>None right now.</T>
        ) : null}
      </p>
      <ul className="divide-y divide-border/60">
        {line.jobs.map((job) => {
          const place = waiting.indexOf(job) + 1;
          const thread = job.threadId === null ? undefined : props.titles.get(job.threadId);
          const since = Math.max(0, props.now - Date.parse(job.startedAt ?? job.askedAt));
          return (
            <li key={job.id} className="group/job min-w-0 py-2 motion-safe:animate-step-in">
              <div className="flex min-w-0 items-baseline gap-2 text-sm">
                <span
                  className={cn(
                    "w-4 shrink-0 text-center text-xs tabular-nums",
                    place === 0 ? "text-info-foreground" : "text-muted-foreground",
                  )}
                >
                  {place === 0 ? <span aria-label={gt`Runs`}>●</span> : place}
                </span>
                <SharedTooltipTrigger
                  render={
                    <span
                      className={cn("min-w-0 flex-1 truncate", place === 0 && "font-medium")}
                      dir={textDirection(job.title)}
                    />
                  }
                  label={job.command}
                >
                  {job.title}
                </SharedTooltipTrigger>
                {since < MINUTE_MS ? null : (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {formatCompactRelativeElapsed(since, m)}
                  </span>
                )}
              </div>
              <div className="flex min-w-0 items-center gap-1 ps-6">
                {thread === undefined ? null : (
                  <button
                    type="button"
                    onClick={() => props.onOpen(thread)}
                    className="min-w-0 cursor-pointer truncate rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    dir={textDirection(thread.title)}
                  >
                    {thread.title}
                  </button>
                )}
                <span className="ms-auto flex shrink-0 gap-0.5 opacity-0 transition-opacity group-focus-within/job:opacity-100 group-hover/job:opacity-100 pointer-coarse:opacity-100">
                  {place > 1 ? (
                    <Button size="xs" variant="ghost-muted" onClick={() => actOn(job, "first")}>
                      <T context="button, put this job at the front of the line">Next</T>
                    </Button>
                  ) : null}
                  {place > 0 ? (
                    <Button size="xs" variant="ghost-muted" onClick={() => actOn(job, "start")}>
                      <T>Start now</T>
                    </Button>
                  ) : null}
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    aria-label={gt`Stop ${{ thread: job.title }}`}
                    onClick={() => actOn(job, "stop")}
                  >
                    <T context="verb, end running work">Stop</T>
                  </Button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function ResultText(props: { readonly result: BoardResult; readonly onOpen: OpenThread }) {
  const { thread, runId, line } = props.result;
  const reply = useEnvironmentQueryData(
    runId === null
      ? null
      : projectEnvironment.runReply({
          environmentId: thread.environmentId,
          input: { runId },
        }),
  );
  return (
    <div className="pt-1 pb-3 ps-9 motion-safe:animate-step-in">
      <ChatMarkdown text={reply?.text ?? line} cwd={undefined} className="text-sm" />
      <Button
        size="sm-pill"
        variant="outline"
        className="mt-3"
        onClick={() => props.onOpen(thread)}
      >
        <T>Open the work</T>
      </Button>
    </div>
  );
}

/** What came of everything lately, so that no answer has to be looked for in a chat. */
function Finished(props: {
  readonly results: ReadonlyArray<BoardResult>;
  readonly now: number;
  readonly onOpen: OpenThread;
}) {
  const gt = useGT();
  const m = useMessages();
  const crew = useCrew();
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const { results } = props;
  if (results.length === 0) return null;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = results.filter(({ title, line, thread }) => {
    const text = `${title} ${line} ${thread.title}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const shown = all || words.length > 0 ? found : found.slice(0, RESULTS_AT_FIRST);
  return (
    <Section
      title={<T context="heading, work that is over">Finished</T>}
      aside={
        results.length > RESULTS_AT_FIRST ? (
          <Input
            size="sm"
            type="search"
            className="w-52 max-w-full"
            aria-label={gt`Find a result`}
            placeholder={gt`Find a result`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        ) : null
      }
    >
      <ul className="mt-1 divide-y divide-border/60">
        {shown.map((result) => {
          const { key, title, line, thread, at } = result;
          const member = crew.get(thread.projectId);
          const expanded = open === key;
          return (
            <li key={key} className="group/crew min-w-0">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : key)}
                className="flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-sm py-2.5 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                {member ? <CrewFace member={member} className="m-0" /> : null}
                <span className="min-w-0 flex-1">
                  <span
                    className="block leading-snug font-medium text-pretty wrap-anywhere"
                    dir={textDirection(title)}
                  >
                    {title}
                  </span>
                  {expanded || title.endsWith("…") ? null : (
                    <span
                      className="mt-0.5 line-clamp-1 text-muted-foreground"
                      dir={textDirection(line)}
                    >
                      {line}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-xs leading-5 tabular-nums text-muted-foreground">
                  {formatCompactRelativeTime(at, m, props.now)}
                </span>
                <ChevronDownIcon
                  aria-hidden
                  className={cn(
                    "mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-150",
                    expanded && "rotate-180",
                  )}
                />
              </button>
              {expanded ? <ResultText result={result} onOpen={props.onOpen} /> : null}
            </li>
          );
        })}
      </ul>
      {shown.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">
          <T>Nothing like that in the last three days.</T>
        </p>
      ) : shown.length < found.length ? (
        <Button size="sm" variant="ghost-muted" className="mt-1" onClick={() => setAll(true)}>
          <T>
            Show all <Var>{found.length}</Var>
          </T>
        </Button>
      ) : null}
    </Section>
  );
}

/** Everything the user has going on, on one page: theirs to do, under way, in line, and over. */
export function JobBoard(props: { readonly environmentId: EnvironmentId }) {
  const { environmentId } = props;
  const navigate = useNavigate();
  const nowIso = useNowMinute();
  // The clock ticks once a minute, and what began since then has not taken less than nothing.
  const now = Date.parse(nowIso);
  const projects = useChiefProjects();
  const threads = useChiefThreads();
  const everyone = useQuietThreadShells();
  const { chiefs, active } = useChiefs();
  const handOvers = useHandOvers();
  const line = useMachineJobs(environmentId);
  const byId = new Map(
    everyone.flatMap((thread) =>
      thread.environmentId === environmentId ? [[thread.id, thread] as const] : [],
    ),
  );
  // Alone, a chief has everything.
  const chiefId = chiefs.length > 1 ? (active?.threadId ?? undefined) : undefined;
  const board = resolveJobBoard(
    handOvers,
    byId,
    resolveCrewFloor(projects, threads, { now: nowIso }),
    chiefId,
  );
  const onOpen: OpenThread = (thread) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  return (
    <div className="flex min-h-0 flex-1 scrollbar-gutter-both flex-col overflow-y-auto px-4 pt-3 pb-10">
      <div className="mx-auto grid w-full max-w-6xl gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-8 lg:order-2">
          <Yours
            environmentId={environmentId}
            threads={threads}
            chiefId={chiefId}
            now={nowIso}
            onOpen={onOpen}
          />
          <MachineLine
            environmentId={environmentId}
            line={line}
            titles={byId}
            now={now}
            onOpen={onOpen}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-8">
          <UnderWay rows={board.jobs} jobs={line.jobs} now={now} onOpen={onOpen} />
          <Finished results={board.results} now={now} onOpen={onOpen} />
        </div>
      </div>
    </div>
  );
}
