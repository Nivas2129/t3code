import {
  type CrewState,
  type CrewStation,
  resolveCrewFloor,
} from "@t3tools/client-runtime/state/crew-floor";
import { resolveStaffInbox } from "@t3tools/client-runtime/state/staff-inbox";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";
import { useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import { LayoutListIcon, PanelLeftOpenIcon, PlusIcon, SettingsIcon } from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { type ReactNode, useState } from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useSidebar } from "~/components/ui/sidebar";
import { useCrewView } from "~/hooks/useCrewView";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useOpenStaffThread } from "~/hooks/useOpenStaffThread";
import { usePrimarySettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { useProjects, useQuietThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { resolveThreadRouteRef } from "~/threadRoutes";

import { assignCrew, CHIEF_CREW, type CrewMember } from "./crew";
import { CrewFace } from "./CrewSprite";

const DOT = {
  needs: { className: "bg-warning", label: msg("Needs you") },
  working: { className: "bg-info", label: msg("Working") },
  done: { className: "bg-success", label: msg("Finished") },
} as const;

function RailFace(props: {
  readonly member: CrewMember | undefined;
  readonly name: string;
  readonly state: CrewState;
  readonly active: boolean;
  readonly onOpen: () => void;
}) {
  const m = useMessages();
  const dot = props.state === "asleep" ? null : DOT[props.state];
  return (
    <li>
      <SharedTooltipTrigger
        side="right"
        render={
          <button
            type="button"
            aria-label={dot ? `${props.name}, ${m(dot.label)}` : props.name}
            aria-current={props.active ? "page" : undefined}
            onClick={props.onOpen}
            className="group/crew relative flex size-13 cursor-pointer items-center justify-center rounded-2xl outline-none transition-colors duration-150 hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:bg-sidebar-row-active"
          />
        }
        label={
          <>
            <span className="font-medium">{props.name}</span>
            {dot ? <span className="ms-1.5 text-muted-foreground">{m(dot.label)}</span> : null}
          </>
        }
      >
        {props.member ? (
          <CrewFace member={props.member} lit className="m-0 size-9.5" />
        ) : (
          <span className="flex size-9.5 items-center justify-center rounded-full bg-sidebar-foreground/12 text-sm font-medium">
            {props.name.slice(0, 1).toUpperCase()}
          </span>
        )}
        {dot ? (
          <span
            aria-hidden
            className={cn(
              "absolute right-1.5 bottom-1.5 size-3 rounded-full border-2 border-sidebar",
              dot.className,
            )}
          />
        ) : null}
      </SharedTooltipTrigger>
    </li>
  );
}

function RailButton(props: {
  readonly label: string;
  readonly active?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      side="right"
      render={
        <Button
          size="icon"
          variant={props.active ? "secondary" : "ghost-muted"}
          aria-label={props.label}
          aria-current={props.active ? "page" : undefined}
          onClick={props.onClick}
        />
      }
      label={props.label}
    >
      {props.children}
    </SharedTooltipTrigger>
  );
}

/** Projects nobody has talked to yet; picking one opens its lead. */
function StartPopover(props: {
  readonly stations: ReadonlyArray<CrewStation>;
  readonly crew: ReadonlyMap<string, CrewMember>;
  readonly onOpen: (station: CrewStation) => void;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button size="icon" variant="ghost-muted" aria-label={gt`Talk to another project`} />
        }
      >
        <PlusIcon />
      </PopoverTrigger>
      <PopoverPopup side="right" align="end">
        {props.stations.length === 0 ? null : (
          <>
            <p className="mb-2 text-sm font-medium">
              <T>Talk to another project</T>
            </p>
            <ul className="grid grid-cols-3 gap-1 sm:grid-cols-4">
              {props.stations.map((station) => {
                const member = props.crew.get(station.project.id);
                return (
                  <li key={`${station.project.environmentId}:${station.project.id}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        props.onOpen(station);
                      }}
                      className="group/crew flex w-24 cursor-pointer flex-col items-center gap-1.5 rounded-lg px-1.5 py-2 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      {member ? <CrewFace member={member} lit className="m-0 size-10" /> : null}
                      <span className="max-w-full truncate">{station.project.title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <Button
          size="sm"
          variant="ghost-muted"
          className="mt-1"
          onClick={() => {
            setOpen(false);
            openCommandPalette({ open: "add-project" });
          }}
        >
          <PlusIcon />
          <T>Add a project</T>
        </Button>
      </PopoverPopup>
    </Popover>
  );
}

/** The chief and everyone with work, as faces. Stands in for the closed sidebar. */
export function CrewRail() {
  const shown = useCrewView();
  return (
    <div
      data-crew-rail={shown ? "" : undefined}
      inert={!shown}
      className="hidden h-dvh w-0 shrink-0 overflow-hidden bg-sidebar data-crew-rail:w-22 md:block [[data-panel-animations=true]_&]:motion-safe:transition-[width] [[data-panel-animations=true]_&]:motion-safe:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:motion-safe:ease-out"
    >
      {shown ? <Rail /> : null}
    </div>
  );
}

function Rail() {
  const gt = useGT();
  const now = useNowMinute();
  const navigate = useNavigate();
  const openStaff = useOpenStaffThread();
  const { toggleSidebar } = useSidebar();
  const environmentId = usePrimaryEnvironmentId();
  const projects = useProjects();
  const threads = useQuietThreadShells();
  const picks = usePrimarySettings((settings) => settings.projectCrew);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const routeRef = resolveThreadRouteRef(useParams({ strict: false }));
  const routeThread =
    routeRef === null
      ? undefined
      : threads.find(
          (thread) =>
            thread.id === routeRef.threadId && thread.environmentId === routeRef.environmentId,
        );

  const crew = assignCrew(projects, picks);
  const stations = Object.values(resolveCrewFloor(projects, threads, { now }).stations).flat();
  // By the last word said to each, so nobody moves when an agent merely finishes.
  const spokenAt = new Map<string, string>();
  for (const thread of threads) {
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    const at = thread.latestUserMessageAt ?? thread.createdAt;
    const key = `${thread.environmentId}:${thread.projectId}`;
    if (at > (spokenAt.get(key) ?? "")) spokenAt.set(key, at);
  }
  const saidTo = ({ project }: CrewStation) =>
    spokenAt.get(`${project.environmentId}:${project.id}`) ?? "";
  const busy = stations
    .filter((station) => saidTo(station) !== "")
    .sort((left, right) => saidTo(right).localeCompare(saidTo(left)));
  const quiet = stations.filter((station) => saidTo(station) === "");

  const chief = threads.find(
    (thread) =>
      thread.source.staffRole === "chief" &&
      thread.archivedAt === null &&
      thread.environmentId === environmentId,
  );
  const chiefNews = chief && resolveStaffInbox([chief], { now }).feed[0];
  const chiefStatus = chief && resolveThreadListRowStatus(chief);
  const chiefState: CrewState = chiefNews
    ? chiefNews.reason === "done"
      ? "done"
      : "needs"
    : chiefStatus === "working" || chiefStatus === "preparing" || chiefStatus === "waiting"
      ? "working"
      : "asleep";
  const open = ({ project, lead }: CrewStation) =>
    void openStaff({
      environmentId: project.environmentId,
      projectId: project.id,
      existing: lead?.id,
    });

  return (
    <nav
      aria-label={gt`Chief of Staff`}
      className="flex h-full w-22 flex-col items-center border-e border-sidebar-border text-sidebar-foreground"
    >
      {/* The window buttons sit here on a Mac. */}
      <div className="drag-region h-(--workspace-topbar-height) w-full shrink-0" />
      <ul className="shrink-0">
        {environmentId === null ? null : (
          <RailFace
            member={CHIEF_CREW}
            name={gt`Chief of Staff`}
            state={chiefState}
            active={routeThread !== undefined && routeThread.id === chief?.id}
            onOpen={() => void openStaff({ environmentId, existing: chief?.id })}
          />
        )}
      </ul>
      <div className="my-2 h-px w-10 shrink-0 bg-sidebar-border" />
      <ul className="[scrollbar-width:none] flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        {busy.map((station) => (
          <RailFace
            key={`${station.project.environmentId}:${station.project.id}`}
            member={crew.get(station.project.id)}
            name={station.project.title}
            state={station.state}
            active={
              routeThread !== undefined &&
              routeThread.projectId === station.project.id &&
              routeThread.environmentId === station.project.environmentId
            }
            onOpen={() => open(station)}
          />
        ))}
      </ul>
      <div className="flex shrink-0 flex-col items-center gap-1 py-3">
        <StartPopover stations={quiet} crew={crew} onOpen={open} />
        <RailButton
          label={gt`Overview`}
          active={pathname === "/overview"}
          onClick={() => void navigate({ to: "/overview" })}
        >
          <LayoutListIcon />
        </RailButton>
        <RailButton label={gt`Settings`} onClick={() => void navigate({ to: "/settings" })}>
          <SettingsIcon />
        </RailButton>
        <RailButton label={gt`Show the full sidebar`} onClick={toggleSidebar}>
          <PanelLeftOpenIcon />
        </RailButton>
      </div>
    </nav>
  );
}
