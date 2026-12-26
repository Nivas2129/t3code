import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type CrewStation, resolveCrewFloor } from "@t3tools/client-runtime/state/crew-floor";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { useNavigate } from "@tanstack/react-router";
import { part, plural, T, useGT, Var } from "gt-react";
import { CheckCheckIcon, LayoutGridIcon, UserPlusIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { SidebarInset } from "~/components/ui/sidebar";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import {
  openChiefs,
  useChiefCrew,
  useChiefProjects,
  useChiefs,
  useChiefThreads,
  useCrew,
} from "~/hooks/useChiefs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useOpenStaffThread } from "~/hooks/useOpenStaffThread";
import { usePrimarySettings, useUpdatePrimarySettings } from "~/hooks/useSettings";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useMarkThreadVisited } from "~/hooks/useThreadActions";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { isPlainShortcut } from "../inbox/inboxShortcuts";
import { PeopleList } from "../people/PeopleList";
import { needsUser, openAddPerson, peopleIn, usePeople } from "../people/usePeople";
import { Bench, stationId } from "./Bench";
import { ChiefBar, chiefPose } from "./ChiefBar";
import { isSameProject, pickCrew } from "./crew";
import { CrewFace, CrewSprite } from "./CrewSprite";
import { bringToFront, unfold } from "./stackOrder";
import { StationRow } from "./StationRow";
import { cardKey, useChiefCards } from "./useChiefCards";
import { useCrewHop } from "./useCrewHop";
import { useQuickReplies } from "./useQuickReplies";

function Section(props: {
  readonly title: ReactNode;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="mt-10 first:mt-0">
      <div className="flex h-7 items-center gap-2">
        <h2 className="text-sm font-medium text-muted-foreground">{props.title}</h2>
        <span className="ms-auto">{props.action}</span>
      </div>
      {props.children}
    </section>
  );
}

/** Every project at a glance: who needs you, what is moving, what finished, who is resting. */
export function OverviewPage() {
  const gt = useGT();
  const now = useNowMinute();
  const navigate = useNavigate();
  const allProjects = useProjects();
  const projects = useChiefProjects();
  const threads = useChiefThreads();
  const crew = useCrew();
  const chiefCrew = useChiefCrew();
  const { chiefs } = useChiefs();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const plays = usePrimarySettings((settings) => settings.plays);
  const picks = usePrimarySettings((settings) => settings.projectCrew);
  const updateSettings = useUpdatePrimarySettings();
  const markVisited = useMarkThreadVisited();
  const openStaff = useOpenStaffThread();
  const { habits, replies } = useQuickReplies();
  const page = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  useCrewHop(page, scroller);
  const [called, setCalled] = useState<{
    readonly stationId: string;
    /** Unset for a project with nothing to report, whose lead takes a new job. */
    readonly threadId: ThreadId | undefined;
  } | null>(null);

  const { stations, counts } = resolveCrewFloor(projects, threads, { now });
  // At rest, a project another app holds too needs one place, which is the one with a lead here.
  const asleep = stations.asleep.filter(
    ({ project }) =>
      project.environmentId === primaryEnvironmentId ||
      !allProjects.some(
        (own) => own.environmentId === primaryEnvironmentId && isSameProject(own, project),
      ),
  );
  const chief = threads.find(
    (thread) =>
      thread.source.staffRole === "chief" &&
      thread.archivedAt === null &&
      thread.environmentId === primaryEnvironmentId,
  );
  const ideas = habits.filter(
    (habit) => habit.kind === "play" && !plays.some((play) => play.prompt === habit.text),
  );
  const openLead = ({ project, lead }: CrewStation) =>
    void openStaff({
      environmentId: project.environmentId,
      projectId: project.id,
      existing: lead?.id,
    });
  const calledStation =
    called === null
      ? undefined
      : Object.values(stations)
          .flat()
          .find((station) => stationId(station) === called.stationId);
  const speaker =
    called === null || calledStation === undefined
      ? null
      : {
          hopId: called.stationId,
          project: calledStation.project,
          member: crew.get(calledStation.project.id),
          thread:
            called.threadId === undefined
              ? calledStation.lead
              : threads.find((thread) => thread.id === called.threadId),
        };
  /** Hearing someone out counts as having seen their result. */
  const heard = () => {
    if (speaker?.thread?.latestRun?.completedAt != null)
      markVisited(
        scopeThreadRef(speaker.thread.environmentId, speaker.thread.id),
        new Date().toISOString(),
      );
  };
  const call = (station: CrewStation, thread?: EnvironmentThreadShell) => {
    const id = stationId(station);
    if (called?.stationId !== id || called.threadId !== thread?.id) heard();
    setCalled({ stationId: id, threadId: thread?.id });
    // On a phone the keyboard would cover what the character has to say.
    if (!matchMedia("(pointer: coarse)").matches) fieldRef.current?.focus();
  };
  const onKey = useStableCallback((event: KeyboardEvent) => {
    // The key lands in the field that takes the focus here.
    if (event.key.length === 1 && event.key !== " " && isPlainShortcut(event))
      fieldRef.current?.focus();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window key listener held while mounted.
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);
  const rows = (list: ReadonlyArray<CrewStation>) => (
    <ul className="flex flex-col">
      {list.map((station) => (
        <StationRow
          key={stationId(station)}
          station={station}
          away={stationId(station) === called?.stationId}
          onCall={(thread) => call(station, thread)}
          member={crew.get(station.project.id)}
          replies={replies}
          onPick={(id) =>
            updateSettings({ projectCrew: pickCrew(crew, picks, station.project.id, id) })
          }
          onOpenLead={() => openLead(station)}
        />
      ))}
    </ul>
  );
  const people = peopleIn(usePeople());
  const { working, done } = counts;
  const waitingCards = useChiefCards().filter(
    ({ threadId, needs: open }) => open !== null && threadId === chief?.id,
  );
  const needs =
    counts.needs +
    waitingCards.length +
    (chiefPose(chief, false) === "needs" ? 1 : 0) +
    people.reduce((count, person) => count + needsUser(person).length, 0);
  const chiefWorking = chief !== undefined && resolveThreadListRowStatus(chief) === "working";
  const headline =
    needs > 0
      ? gt`${plural({ needs }, { one: part`${{ needs }} thing needs you`, other: part`${{ needs }} things need you` })}`
      : working > 0 || chiefWorking
        ? gt`Nothing needs you right now`
        : done > 0
          ? gt`Everyone is finished`
          : gt`All quiet`;
  const empty = projects.every((project) => project.isScratch === true);

  return (
    <SidebarInset
      {...workspaceAreaProps("overview", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div ref={page} className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron}>
          <WorkspaceBreadcrumb ariaLabel={gt`Overview breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T>Overview</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <Button size="xs" variant="ghost-muted" className="ms-auto" onClick={openChiefs}>
            {chiefs.length > 1 ? <T>Chiefs of Staff</T> : <T>Add another Chief of Staff</T>}
          </Button>
        </WorkspacePageHeader>
        <div
          ref={scroller}
          className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-y-auto"
        >
          {empty ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia>
                  <CrewSprite member={chiefCrew} pose="idle" className="size-28" />
                </EmptyMedia>
                <EmptyTitle>
                  <T>No projects yet</T>
                </EmptyTitle>
                <EmptyDescription>
                  <T>Add a project from the sidebar and someone will take charge of it here.</T>
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="mx-auto w-full max-w-4xl px-5 pt-8 pb-40">
              <div className="mb-10">
                <p
                  key={headline}
                  className="text-2xl font-semibold tracking-tight text-balance motion-safe:animate-step-in"
                >
                  {headline}
                </p>
                {working + done > 0 ? (
                  <p className="mt-1 text-sm tabular-nums text-muted-foreground">
                    {working === 0 ? (
                      <T>
                        <Var>{done}</Var> finished since you last looked
                      </T>
                    ) : done === 0 ? (
                      <T>
                        <Var>{working}</Var> working
                      </T>
                    ) : (
                      <T>
                        <Var>{working}</Var> working, <Var>{done}</Var> finished since you last
                        looked
                      </T>
                    )}
                  </p>
                ) : null}
              </div>
              {chief !== undefined && waitingCards.length > 0 ? (
                <Section title={<T>From your Chief of Staff</T>}>
                  <ul className="mt-2 flex flex-col gap-px">
                    {waitingCards.map((card) => {
                      const member =
                        (card.projectId === null ? undefined : crew.get(card.projectId)) ??
                        chiefCrew;
                      return (
                        <li key={card.task} className="motion-safe:animate-step-in">
                          <button
                            type="button"
                            onClick={() => {
                              unfold();
                              bringToFront({ key: cardKey(card) });
                              void openStaff({
                                environmentId: chief.environmentId,
                                existing: chief.id,
                              });
                            }}
                            className="group/crew -mx-2 flex min-h-11 w-[calc(100%+1rem)] cursor-pointer text-start items-center gap-3 rounded-lg px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          >
                            {member ? (
                              <CrewFace member={member} lit className="m-0 size-8" />
                            ) : null}
                            <span className="shrink-0 font-medium">{card.title}</span>
                            <span className="min-w-0 truncate text-muted-foreground">
                              {card.line}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </Section>
              ) : null}
              {stations.needs.length > 0 ? (
                <Section
                  title={<T>Needs you</T>}
                  action={
                    <Button
                      size="xs"
                      variant="ghost-muted"
                      onClick={() => void navigate({ to: "/inbox" })}
                    >
                      <T>Go through them in the Inbox</T>
                    </Button>
                  }
                >
                  {rows(stations.needs)}
                </Section>
              ) : null}
              {stations.working.length > 0 ? (
                <Section
                  title={<T>Working</T>}
                  action={
                    <Button
                      size="xs"
                      variant="ghost-muted"
                      onClick={() => void navigate({ to: "/live", search: { view: "watch" } })}
                    >
                      <LayoutGridIcon />
                      <T>Watch live</T>
                    </Button>
                  }
                >
                  {rows(stations.working)}
                </Section>
              ) : null}
              {stations.done.length > 0 ? (
                <Section
                  title={<T>Finished</T>}
                  action={
                    <Button
                      size="xs"
                      variant="ghost-muted"
                      onClick={() => {
                        const at = new Date().toISOString();
                        for (const { lines } of stations.done)
                          for (const { thread } of lines)
                            markVisited(scopeThreadRef(thread.environmentId, thread.id), at);
                      }}
                    >
                      <CheckCheckIcon />
                      <T>Mark all as seen</T>
                    </Button>
                  }
                >
                  {rows(stations.done)}
                </Section>
              ) : null}
              {asleep.length > 0 ? (
                <Section title={<T>Resting</T>}>
                  <div className="mt-3">
                    <Bench
                      stations={asleep}
                      crew={crew}
                      awayId={called?.stationId ?? null}
                      onOpen={call}
                    />
                  </div>
                </Section>
              ) : null}
              <Section
                title={<T>People</T>}
                action={
                  <Button size="xs" variant="ghost-muted" onClick={openAddPerson}>
                    <UserPlusIcon />
                    <T>Add a person</T>
                  </Button>
                }
              >
                <PeopleList />
              </Section>
            </div>
          )}
        </div>
        {primaryEnvironmentId === null ? null : (
          <ChiefBar
            environmentId={primaryEnvironmentId}
            chief={chief}
            plays={plays}
            ideas={ideas}
            replies={replies}
            speaker={speaker}
            people={Object.values(stations)
              .flat()
              .map((station) => ({
                id: stationId(station),
                title: station.project.title,
                member: crew.get(station.project.id),
                // Someone with news brings it; anyone else takes a new job.
                onCall: () => call(station, station.lines[0]?.thread),
              }))}
            fieldRef={fieldRef}
            onDismiss={(hopId) => {
              if (hopId !== called?.stationId) return;
              heard();
              setCalled(null);
            }}
            onPlaysChange={(next) => updateSettings({ plays: next })}
          />
        )}
      </div>
    </SidebarInset>
  );
}
