import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveStaffInbox } from "@t3tools/client-runtime/state/staff-inbox";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { useNavigate } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { T, useGT, useMessages, Var } from "gt-react";
import { type ReactNode, useEffect, useState } from "react";

import type { CrewPose } from "~/components/overview/crew";
import { CrewSprite } from "~/components/overview/CrewSprite";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Kbd } from "~/components/ui/kbd";
import { SidebarInset } from "~/components/ui/sidebar";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useChiefCrew, useChiefThreads } from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { plainReply, useRunReply } from "~/hooks/useRunReply";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useThreadActions } from "~/hooks/useThreadActions";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects } from "~/state/entities";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";

import { INBOX_REASON, InboxCard, InboxThreadIcon } from "./InboxCard";
import { isPlainShortcut } from "./inboxShortcuts";

const VIEWS = ["focus", "feed", "later"] as const;
type InboxView = (typeof VIEWS)[number];

const keyOf = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

function InboxEmpty(props: {
  readonly title: ReactNode;
  readonly pose?: CrewPose;
  readonly children: ReactNode;
}) {
  const chiefCrew = useChiefCrew();
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia>
          <span className="group/crew block">
            <CrewSprite member={chiefCrew} pose={props.pose ?? "idle"} className="size-28" />
          </span>
        </EmptyMedia>
        <EmptyTitle>{props.title}</EmptyTitle>
        <EmptyDescription>{props.children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function InboxRow(props: {
  readonly thread: EnvironmentThreadShell;
  readonly icon: ReactNode;
  readonly projectTitle: string | undefined;
  readonly trailing: ReactNode;
  readonly onOpen: () => void;
}) {
  const text = plainReply(useRunReply(props.thread) ?? "");
  return (
    <li className="flex min-w-0 items-center gap-3 border-b border-border last:border-b-0">
      <button
        type="button"
        onClick={props.onOpen}
        className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-md px-2 py-3 text-start outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="mt-0.5">{props.icon}</span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-sm font-medium" dir={textDirection(props.thread.title)}>
              {props.thread.title}
            </span>
            {props.projectTitle ? (
              <span className="shrink-0 text-xs text-muted-foreground">{props.projectTitle}</span>
            ) : null}
          </span>
          {text === "" ? null : (
            <span className="mt-0.5 line-clamp-2 text-sm text-muted-foreground wrap-anywhere">
              {text}
            </span>
          )}
        </span>
      </button>
      <span className="flex shrink-0 items-center gap-2 pe-2">{props.trailing}</span>
    </li>
  );
}

export function InboxPage(props: { readonly startAt?: string | undefined }) {
  const gt = useGT();
  const m = useMessages();
  const now = useNowMinute();
  const navigate = useNavigate();
  const projects = useProjects();
  const { unsnoozeThread } = useThreadActions();
  const inbox = resolveStaffInbox(useChiefThreads(), { now });
  const [view, setView] = useState<InboxView>("focus");
  // The longest wait comes first and new ones join the end, so when an item leaves the next one
  // takes its position.
  const { focus, feed, later } = inbox;
  const [position, setPosition] = useState(() =>
    Math.max(
      0,
      focus.findIndex((entry) => entry.thread.id === props.startAt),
    ),
  );
  const [direction, setDirection] = useState<"next" | "previous">("next");
  const index = focus.length === 0 ? 0 : position % focus.length;
  const current = focus[index];
  const step = (by: number) => {
    if (focus.length < 2) return;
    setDirection(by > 0 ? "next" : "previous");
    setPosition((index + by + focus.length) % focus.length);
  };

  const projectOf = (thread: EnvironmentThreadShell) => {
    const project = projects.find(
      (candidate) =>
        candidate.environmentId === thread.environmentId && candidate.id === thread.projectId,
    );
    return project?.isScratch ? undefined : project;
  };
  const open = (thread: EnvironmentThreadShell) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  const onKey = useStableCallback((event: KeyboardEvent) => {
    if (view !== "focus" || !isPlainShortcut(event)) return;
    if (event.key === "j" || event.key === "ArrowRight") step(1);
    else if (event.key === "k" || event.key === "ArrowLeft") step(-1);
    else if (event.key === "o" && current !== undefined) open(current.thread);
    else return;
    event.preventDefault();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window key listener held while mounted.
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);
  const labels = {
    focus: gt({ context: "inbox view with one item at a time" })`Focus`,
    feed: gt({ context: "inbox view listing everything" })`Feed`,
    later: gt({ context: "inbox view of snoozed threads" })`Later`,
  } satisfies Record<InboxView, string>;

  return (
    <SidebarInset
      {...workspaceAreaProps("inbox", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron}>
          <WorkspaceBreadcrumb ariaLabel={gt`Inbox breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T>Inbox</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <ToggleGroup
            aria-label={gt`Inbox view`}
            value={[view]}
            onValueChange={(value) => {
              const next = VIEWS.find((candidate) => candidate === value[0]);
              if (next) setView(next);
            }}
          >
            {VIEWS.map((id) => (
              <ToggleGroupItem key={id} value={id}>
                {labels[id]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {view === "focus" && focus.length > 0 ? (
            <div className="ms-auto flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
              <span>
                <T>
                  <Var>{index + 1}</Var> of <Var>{focus.length}</Var>
                </T>
              </span>
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Previous`}
                disabled={focus.length < 2}
                onClick={() => step(-1)}
              >
                <ChevronLeftIcon />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Next`}
                disabled={focus.length < 2}
                onClick={() => step(1)}
              >
                <ChevronRightIcon />
              </Button>
            </div>
          ) : null}
        </WorkspacePageHeader>
        <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-y-auto">
          {view === "focus" ? (
            current === undefined ? (
              <InboxEmpty pose="done" title={<T>Nothing needs you</T>}>
                <T>Questions, approvals and stopped threads from every project show up here.</T>
              </InboxEmpty>
            ) : (
              <div className="m-auto w-full max-w-2xl px-5 py-10">
                <div
                  key={keyOf(current.thread)}
                  data-direction={direction}
                  className="inbox-card-in relative z-10"
                >
                  <InboxCard
                    entry={current}
                    project={projectOf(current.thread)}
                    now={now}
                    canSkip={focus.length > 1}
                    onSkip={() => step(1)}
                    onOpen={() => open(current.thread)}
                  />
                </div>
                {focus.slice(1, 3).map((entry, depth) => (
                  <div
                    key={keyOf(entry.thread)}
                    aria-hidden
                    className="-mt-px h-2 rounded-b-xl border border-t-0 border-border bg-card"
                    style={{ marginInline: `${(depth + 1) * 0.75}rem`, opacity: 0.7 - depth * 0.3 }}
                  />
                ))}
                <p className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground pointer-coarse:hidden">
                  <span className="flex items-center gap-1.5">
                    <Kbd>1</Kbd>
                    <T>choose</T>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Kbd>↵</Kbd>
                    <T context="verb, send the answer">send</T>
                  </span>
                  {focus.length > 1 ? (
                    <span className="flex items-center gap-1.5">
                      <Kbd>J</Kbd>
                      <Kbd>K</Kbd>
                      <T>next and previous</T>
                    </span>
                  ) : null}
                  <span className="flex items-center gap-1.5">
                    <Kbd>O</Kbd>
                    <T>open thread</T>
                  </span>
                </p>
              </div>
            )
          ) : null}
          {view === "feed" ? (
            feed.length === 0 ? (
              <InboxEmpty title={<T>Nothing new</T>}>
                <T>Results you have not opened yet show up here.</T>
              </InboxEmpty>
            ) : (
              <ul className="mx-auto w-full max-w-3xl px-5 py-6">
                {feed.map((entry) => (
                  <InboxRow
                    key={keyOf(entry.thread)}
                    thread={entry.thread}
                    icon={<InboxThreadIcon entry={entry} project={projectOf(entry.thread)} />}
                    projectTitle={projectOf(entry.thread)?.title}
                    onOpen={() => open(entry.thread)}
                    trailing={
                      <>
                        <Badge variant={INBOX_REASON[entry.reason].variant}>
                          {m(INBOX_REASON[entry.reason].label)}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {formatRelativeTimeLabel(entry.at, m)}
                        </span>
                      </>
                    }
                  />
                ))}
              </ul>
            )
          ) : null}
          {view === "later" ? (
            later.length === 0 ? (
              <InboxEmpty pose="asleep" title={<T>Nothing for later</T>}>
                <T>Threads you snooze wait here until they wake.</T>
              </InboxEmpty>
            ) : (
              <ul className="mx-auto w-full max-w-3xl px-5 py-6">
                {later.map((thread) => (
                  <InboxRow
                    key={keyOf(thread)}
                    thread={thread}
                    icon={<InboxThreadIcon entry={{ thread }} project={projectOf(thread)} />}
                    projectTitle={projectOf(thread)?.title}
                    onOpen={() => open(thread)}
                    trailing={
                      <>
                        <span className="text-xs text-muted-foreground">
                          {snoozeWakeLabel(thread.snoozedUntil ?? now, { now }, m)}
                        </span>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() =>
                            void unsnoozeThread(scopeThreadRef(thread.environmentId, thread.id))
                          }
                        >
                          <T>Wake now</T>
                        </Button>
                      </>
                    }
                  />
                ))}
              </ul>
            )
          ) : null}
        </div>
      </div>
    </SidebarInset>
  );
}
