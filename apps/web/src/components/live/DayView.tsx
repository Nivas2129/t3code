import { chiefOfThread } from "@t3tools/contracts/settings";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatCompactRelativeElapsed } from "@t3tools/client-runtime/relative-time";
import {
  type DayLane,
  type DayRow,
  resolveDayLog,
  withLiveRuns,
} from "@t3tools/client-runtime/state/day-log";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useNavigate } from "@tanstack/react-router";
import { getLocale, T, useGT, useMessages, Var } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";

import { CrewFace } from "~/components/overview/CrewSprite";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { useChiefCrew, useChiefs, useChiefThreads, useCrew } from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQueryData } from "~/state/query";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";
import { formatShortTimestamp } from "~/timestampFormat";

const HOUR_MS = 3_600_000;
const ROW_LIMIT = 6;
/** Hours between two marks, so that a long day keeps room for their names. */
const HOUR_STEPS = [0.25, 0.5, 1, 2, 3, 4, 6];
const MARK_LIMIT = 8;

const dayStart = (back: number) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - back);
  return date.getTime();
};

function marksIn(from: number, to: number) {
  const step =
    (HOUR_STEPS.find((hours) => (to - from) / (hours * HOUR_MS) <= MARK_LIMIT) ?? 6) * HOUR_MS;
  // Counted from local midnight, so a mark stands on the hour in every time zone.
  const midnight = new Date(from).setHours(0, 0, 0, 0);
  const marks: Array<number> = [];
  for (let at = midnight + Math.ceil((from - midnight) / step) * step; at < to; at += step)
    marks.push(at);
  return marks;
}

function Figure(props: { readonly value: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col-reverse">
      <dt className="text-sm text-muted-foreground">{props.children}</dt>
      <dd className="text-2xl font-semibold tracking-tight tabular-nums">{props.value}</dd>
    </div>
  );
}

function Lane(props: {
  readonly lane: DayLane;
  readonly face: ReactNode;
  readonly name: ReactNode;
  readonly color: string;
  readonly index: number;
  readonly place: (at: number) => number;
  readonly now: number;
  readonly onOpen: (threadId: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [expanded, setExpanded] = useState(false);
  const { lane, place } = props;
  // One thread, so its lane is its row.
  const chief = lane.projectId === "";
  const rows = expanded ? lane.rows : lane.rows.slice(0, ROW_LIMIT);
  const time = (at: number) => formatShortTimestamp(new Date(at).toISOString(), timestampFormat);
  const span = (from: number, to: number) =>
    ({
      insetInlineStart: `${place(from) * 100}%`,
      width: `${(place(to) - place(from)) * 100}%`,
    }) satisfies CSSProperties;
  const nameOf = (row: DayRow) =>
    row.staffRole === "lead"
      ? gt`Lead`
      : row.staffRole === "chief"
        ? gt`Chief of Staff`
        : row.title;
  return (
    <section
      className="mt-5 first:mt-0"
      style={{ "--crew": props.color, "--lane": props.index } as CSSProperties}
    >
      <h2 className={cn("flex h-7 items-center gap-2 text-sm font-medium", chief && "-mb-7")}>
        {props.face}
        <span className="truncate">{props.name}</span>
      </h2>
      <ul>
        {rows.map((row) => (
          <li
            key={row.threadId}
            className="group/row flex flex-col rounded-md hover:bg-accent/50 sm:h-7 sm:flex-row sm:items-center"
          >
            <button
              type="button"
              onClick={() => props.onOpen(row.threadId)}
              className="h-7 min-w-0 shrink-0 cursor-pointer truncate rounded-sm ps-9 pe-3 text-start text-sm text-muted-foreground outline-none group-hover/row:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:w-56"
              dir={textDirection(nameOf(row))}
            >
              {chief ? <span className="sr-only">{nameOf(row)}</span> : nameOf(row)}
            </button>
            <div className="relative mx-9 h-5 shrink-0 sm:mx-0 sm:shrink sm:flex-1">
              {row.waits.map((wait) => (
                <SharedTooltipTrigger
                  key={wait.from}
                  render={
                    <span
                      className="absolute inset-y-0 flex items-center"
                      style={span(wait.from, wait.to)}
                    >
                      <span className="h-px w-full bg-warning/70" />
                    </span>
                  }
                  label={gt`Waited for you ${{ time: formatCompactRelativeElapsed(wait.to - wait.from, m) }}`}
                />
              ))}
              {row.bars.map((bar) => {
                const to = bar.to ?? props.now;
                return (
                  <SharedTooltipTrigger
                    key={bar.runId}
                    render={
                      <span
                        className={cn(
                          "day-bar absolute inset-y-1 min-w-1 cursor-pointer rounded-sm",
                          bar.failed ? "bg-destructive" : "bg-(--crew)",
                          row.staffRole !== null && "opacity-45",
                          bar.to === null && "rounded-e-none",
                        )}
                        style={span(bar.from, to)}
                        onClick={() => props.onOpen(row.threadId)}
                      />
                    }
                    label={
                      bar.to === null
                        ? gt`Since ${{ time: time(bar.from) }}, still working`
                        : gt`${{ from: time(bar.from) }} to ${{ to: time(to) }}`
                    }
                  />
                );
              })}
            </div>
          </li>
        ))}
      </ul>
      {lane.rows.length > rows.length ? (
        <div className="ps-7">
          <Button size="xs" variant="ghost-muted" onClick={() => setExpanded(true)}>
            <T>
              Show <Var>{lane.rows.length - rows.length}</Var> more
            </T>
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** Who worked when on one day, and where finished work waited for the user. */
export function DayView(props: { readonly environmentId: EnvironmentId }) {
  const { environmentId } = props;
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const now = Date.parse(useNowMinute());
  const [back, setBack] = useState(0);
  const projects = useProjects();
  const allThreads = useQuietThreadShells();
  const threads = useChiefThreads();
  const { chiefs, active } = useChiefs();
  const chiefCrew = useChiefCrew();
  const crew = useCrew();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const since = dayStart(back);
  const until = dayStart(back - 1);
  const log = useEnvironmentQueryData(
    projectEnvironment.runLog({
      environmentId,
      input: { since: new Date(since).toISOString(), until: new Date(until).toISOString() },
    }),
  );
  const day =
    log === null
      ? null
      : resolveDayLog(
          withLiveRuns(
            log.runs.filter(
              ({ threadId, projectId }) =>
                chiefOfThread(chiefs, {
                  id: threadId,
                  projectId,
                  launchedFrom: allThreads.find(({ id }) => id === threadId)?.source.launchedFrom,
                }) === active,
            ),
            // ponytail: other apps only add each thread's latest run; read their logs too once they
            // keep one.
            threads,
            { since, until },
          ),
          now,
        );
  const title =
    back === 0
      ? gt`Today`
      : back === 1
        ? gt`Yesterday`
        : new Intl.DateTimeFormat(getLocale(), {
            weekday: "long",
            month: "long",
            day: "numeric",
          }).format(since);
  const open = (threadId: string) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(
        scopeThreadRef(
          threads.find(({ id }) => id === threadId)?.environmentId ?? environmentId,
          ThreadId.make(threadId),
        ),
      ),
    });
  const span = (ms: number) => formatCompactRelativeElapsed(Math.max(ms, 60_000), m);
  const place = (at: number) => {
    if (day === null) return 0;
    // A little air at the end, and a day of one short run still has a width.
    const length = Math.max(day.to - day.from, 10 * 60_000) * 1.02;
    return Math.min(1, Math.max(0, (at - day.from) / length));
  };
  return (
    <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-5 pt-6 pb-16">
        <div className="flex items-center gap-1">
          <h2 className="me-1 text-2xl font-semibold tracking-tight">{title}</h2>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`Day before`}
            onClick={() => setBack(back + 1)}
          >
            <ChevronLeftIcon className="rtl:rotate-180" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`Next day`}
            disabled={back === 0}
            onClick={() => setBack(back - 1)}
          >
            <ChevronRightIcon className="rtl:rotate-180" />
          </Button>
        </div>
        {log === null ? (
          <div className="flex h-40 items-center justify-center">
            <Spinner />
          </div>
        ) : day === null ? (
          <p className="mt-2 text-sm text-muted-foreground">
            <T>Nobody worked on this day.</T>
          </p>
        ) : (
          <div key={back}>
            <dl className="mt-5 mb-8 flex flex-wrap gap-x-10 gap-y-4">
              <Figure value={day.jobs}>
                <T context="number of threads agents worked on">jobs</T>
              </Figure>
              <Figure value={span(day.worked)}>
                {day.busy > 0 && day.worked / day.busy >= 1.1 ? (
                  <T>
                    of work, done in <Var>{span(day.busy)}</Var>
                  </T>
                ) : (
                  <T>of work</T>
                )}
              </Figure>
              {day.longestWait === null ? null : (
                <Figure value={span(day.longestWait.to - day.longestWait.from)}>
                  <span className="flex min-w-0 max-w-72 gap-1">
                    <span className="shrink-0">
                      <T>longest wait for you, in</T>
                    </span>
                    <button
                      type="button"
                      onClick={() => open(day.longestWait!.threadId)}
                      className="min-w-0 cursor-pointer truncate rounded-sm text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      {day.longestWait.title}
                    </button>
                  </span>
                </Figure>
              )}
            </dl>
            <div className="relative">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 start-9 end-9 sm:start-56 sm:end-0"
              >
                {marksIn(day.from, day.to).map((at) => (
                  <span
                    key={at}
                    className="absolute inset-y-0 w-px bg-border/70 max-sm:not-nth-[3n+1]:hidden"
                    style={{ insetInlineStart: `${place(at) * 100}%` }}
                  >
                    <span className="absolute -top-5 -translate-x-1/2 text-xs whitespace-nowrap tabular-nums text-muted-foreground">
                      {formatShortTimestamp(new Date(at).toISOString(), timestampFormat)}
                    </span>
                  </span>
                ))}
              </div>
              {day.lanes.map((lane, index) => {
                const chief = lane.projectId === "";
                const member = chief
                  ? chiefCrew
                  : projects.some(({ id }) => id === lane.projectId)
                    ? [...crew].find(([id]) => id === lane.projectId)?.[1]
                    : undefined;
                return (
                  <Lane
                    key={lane.projectId}
                    lane={lane}
                    index={index}
                    face={member ? <CrewFace member={member} lit className="m-0 size-7" /> : null}
                    name={
                      chief ? (
                        <T>Chief of Staff</T>
                      ) : (
                        (projects.find(({ id }) => id === lane.projectId)?.title ?? (
                          <T>Other work</T>
                        ))
                      )
                    }
                    color={member?.color ?? "var(--muted-foreground)"}
                    place={place}
                    now={now}
                    onOpen={open}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
