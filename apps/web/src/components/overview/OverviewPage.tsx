import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type CrewStation, resolveCrewFloor } from "@t3tools/client-runtime/state/crew-floor";
import { useNavigate } from "@tanstack/react-router";
import { part, plural, T, useGT, useMessages, Var } from "gt-react";
import { CheckCheckIcon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { SidebarInset } from "~/components/ui/sidebar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useOpenStaffThread } from "~/hooks/useOpenStaffThread";
import { usePrimarySettings, useUpdatePrimarySettings } from "~/hooks/useSettings";
import { useMarkThreadVisited } from "~/hooks/useThreadActions";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQueryData } from "~/state/query";

import { ChiefBar } from "./ChiefBar";
import { assignCrew, CHIEF_CREW, type CrewMember } from "./crew";
import { CrewSprite } from "./CrewSprite";
import { StationRow } from "./StationRow";
import { useCrewHop } from "./useCrewHop";

const REPLY_LIMIT = 3;
const BENCH_LIMIT = 18;
/** Sent as typed, so agents read the same words in every language. */
const DEFAULT_REPLIES = ["Commit and push", "Open a pull request", "What is left?"] as const;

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

/** Projects with nothing going on, asleep on a shelf. Pointing at one wakes it. */
function Bench(props: {
  readonly stations: ReadonlyArray<CrewStation>;
  readonly crew: ReadonlyMap<string, CrewMember>;
  readonly onOpen: (station: CrewStation) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [all, setAll] = useState(false);
  const shown = all ? props.stations : props.stations.slice(0, BENCH_LIMIT);
  const hidden = props.stations.length - shown.length;
  return (
    <>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-y-5">
        {shown.map((station) => {
          const { project, lastActiveAt } = station;
          const member = props.crew.get(project.id);
          return (
            <li key={`${project.environmentId}:${project.id}`} className="min-w-0">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={() => props.onOpen(station)}
                      className="group/crew flex w-full min-w-0 cursor-pointer flex-col items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    />
                  }
                >
                  <span className="flex w-full justify-center border-b border-border transition-colors duration-200 group-hover/crew:border-foreground/40">
                    <span className="group-hover/crew:hidden group-focus-visible/crew:hidden">
                      <CrewSprite
                        member={member}
                        pose="asleep"
                        hopId={`${project.environmentId}:${project.id}`}
                        className="size-16 opacity-80"
                      />
                    </span>
                    <span className="hidden group-hover/crew:block group-focus-visible/crew:block">
                      <CrewSprite
                        member={member}
                        pose="idle"
                        className="crew-pose-replay size-16"
                      />
                    </span>
                  </span>
                  <span className="mt-1.5 max-w-full truncate px-1 text-xs text-muted-foreground group-hover/crew:text-foreground">
                    {project.title}
                  </span>
                </TooltipTrigger>
                <TooltipPopup>
                  {lastActiveAt === null
                    ? gt`Nothing has run here yet`
                    : gt`Last active ${{ when: formatRelativeTimeLabel(lastActiveAt, m) }}`}
                </TooltipPopup>
              </Tooltip>
            </li>
          );
        })}
      </ul>
      {hidden > 0 ? (
        <div className="mt-3">
          <Button size="xs" variant="ghost-muted" onClick={() => setAll(true)}>
            <T>
              Show <Var>{hidden}</Var> more
            </T>
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** Every project at a glance: who needs you, what is moving, what finished, who is resting. */
export function OverviewPage() {
  const gt = useGT();
  const now = useNowMinute();
  const navigate = useNavigate();
  const projects = useProjects();
  const threads = useQuietThreadShells();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const plays = usePrimarySettings((settings) => settings.plays);
  const picks = usePrimarySettings((settings) => settings.projectCrew);
  const updateSettings = useUpdatePrimarySettings();
  const markVisited = useMarkThreadVisited();
  const openStaff = useOpenStaffThread();
  const habits =
    useEnvironmentQueryData(
      primaryEnvironmentId === null
        ? null
        : projectEnvironment.promptHabits({ environmentId: primaryEnvironmentId, input: {} }),
    )?.habits ?? [];
  const floor = useRef<HTMLDivElement>(null);
  useCrewHop(floor);

  const { stations, counts } = resolveCrewFloor(projects, threads, { now });
  const crew = assignCrew(projects, picks);
  const chief = threads.find(
    (thread) =>
      thread.source.staffRole === "chief" &&
      thread.archivedAt === null &&
      thread.environmentId === primaryEnvironmentId,
  );
  const usual = habits.filter((habit) => habit.kind === "reply");
  const replies = [
    ...usual.map(({ text, count }) => ({
      text,
      hint: gt`You have sent this ${plural({ count }, { one: part`${{ count }} time`, other: part`${{ count }} times` })}`,
    })),
    ...DEFAULT_REPLIES.filter(
      (text) => !usual.some((habit) => habit.text.toLowerCase() === text.toLowerCase()),
    ).map((text) => ({ text })),
  ].slice(0, REPLY_LIMIT);
  const ideas = habits.filter(
    (habit) => habit.kind === "play" && !plays.some((play) => play.prompt === habit.text),
  );
  const openLead = ({ project, lead }: CrewStation) =>
    void openStaff({
      environmentId: project.environmentId,
      projectId: project.id,
      existing: lead?.id,
    });
  const rows = (list: ReadonlyArray<CrewStation>) => (
    <ul className="flex flex-col">
      {list.map((station) => (
        <StationRow
          key={`${station.project.environmentId}:${station.project.id}`}
          station={station}
          member={crew.get(station.project.id)}
          replies={replies}
          onPick={(id) => updateSettings({ projectCrew: { ...picks, [station.project.id]: id } })}
          onOpenLead={() => openLead(station)}
        />
      ))}
    </ul>
  );
  const { needs, working, done } = counts;
  const headline =
    needs > 0
      ? gt`${plural({ needs }, { one: part`${{ needs }} thing needs you`, other: part`${{ needs }} things need you` })}`
      : working > 0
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
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron}>
          <WorkspaceBreadcrumb ariaLabel={gt`Overview breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">
                <T>Overview</T>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        </WorkspacePageHeader>
        <div className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-y-auto">
          {empty ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia>
                  <CrewSprite member={CHIEF_CREW} pose="idle" className="size-28" />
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
            <div ref={floor} className="relative mx-auto w-full max-w-4xl px-5 pt-8 pb-40">
              <div className="mb-10">
                <p className="text-2xl font-semibold tracking-tight text-balance">{headline}</p>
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
                <Section title={<T>Working</T>}>{rows(stations.working)}</Section>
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
              {stations.asleep.length > 0 ? (
                <Section title={<T>Resting</T>}>
                  <div className="mt-3">
                    <Bench stations={stations.asleep} crew={crew} onOpen={openLead} />
                  </div>
                </Section>
              ) : null}
            </div>
          )}
        </div>
        {primaryEnvironmentId === null ? null : (
          <ChiefBar
            environmentId={primaryEnvironmentId}
            chief={chief}
            plays={plays}
            ideas={ideas}
            onPlaysChange={(next) => updateSettings({ plays: next })}
          />
        )}
      </div>
    </SidebarInset>
  );
}
